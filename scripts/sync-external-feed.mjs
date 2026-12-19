import { createHash } from "node:crypto";
import { cert, getApps, initializeApp } from "firebase-admin/app";
import { getDatabase } from "firebase-admin/database";

const feedUrl = process.env.RENTAL_FEED_URL;
const databaseURL = process.env.FIREBASE_DATABASE_URL;
const serviceAccountJson = process.env.FIREBASE_SERVICE_ACCOUNT_JSON;
const token = process.env.RENTAL_FEED_BEARER_TOKEN;

if (!feedUrl || !databaseURL || !serviceAccountJson) {
  console.log("External feed sync skipped: configure RENTAL_FEED_URL, FIREBASE_DATABASE_URL and FIREBASE_SERVICE_ACCOUNT_JSON.");
  process.exit(0);
}
if (!feedUrl.startsWith("https://")) throw new Error("RENTAL_FEED_URL must use HTTPS.");

const serviceAccount = JSON.parse(serviceAccountJson);
const app = getApps()[0] || initializeApp({ credential: cert(serviceAccount), databaseURL });
const db = getDatabase(app);

const response = await fetch(feedUrl, {
  headers: { Accept: "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}) },
  signal: AbortSignal.timeout(25000)
});
if (!response.ok) throw new Error(`Partner feed returned HTTP ${response.status}`);
const payload = await response.json();
const rows = Array.isArray(payload) ? payload : (payload.listings || payload.results || payload.data || []);
if (!Array.isArray(rows)) throw new Error("Feed must return an array or { listings: [] }.");

const now = Date.now();
const maxAgeMs = 30 * 24 * 60 * 60 * 1000;
const allowedTypes = new Set(["Flat", "House", "Room", "PG", "Studio"]);
const asDate = (value) => {
  if (!value) return null;
  const n = Number(value);
  const d = new Date(Number.isFinite(n) && n < 1e12 ? n * 1000 : value);
  return Number.isNaN(d.getTime()) ? null : d.getTime();
};
const safeUrl = (value) => {
  try { const url = new URL(value); return url.protocol === "https:" ? url.toString() : null; }
  catch { return null; }
};
const cleanText = (value, max = 180) => String(value ?? "").trim().slice(0, max);
const normalized = {};

for (const row of rows) {
  const sourceName = cleanText(row.sourceName || payload.sourceName || payload.source || "Authorized partner", 80);
  const sourceUrl = safeUrl(row.sourceUrl || row.url || row.listingUrl);
  const sourceId = cleanText(row.sourceId || row.id || row.listingId, 120);
  const title = cleanText(row.title || row.name, 140);
  const city = cleanText(row.city || "Hyderabad", 80);
  const rent = Number(row.rent ?? row.monthlyRent ?? row.price);
  const status = cleanText(row.status || (row.available === true ? "active" : ""), 24).toLowerCase();
  const updatedAt = asDate(row.sourceUpdatedAt || row.updatedAt || row.postedAt);
  if (!sourceUrl || !sourceId || !title || !Number.isFinite(rent) || rent <= 0) continue;
  if (!/hyderabad/i.test(city)) continue;
  if (status && !["active", "available", "live"].includes(status)) continue;
  if (updatedAt && now - updatedAt > maxAgeMs) continue;

  const typeRaw = cleanText(row.type || row.propertyType || "Flat", 30).toLowerCase();
  const type = typeRaw.includes("pg") ? "PG" : typeRaw.includes("room") ? "Room" :
    typeRaw.includes("house") || typeRaw.includes("villa") ? "House" :
    typeRaw.includes("studio") ? "Studio" : "Flat";
  const images = (Array.isArray(row.images) ? row.images : row.image ? [row.image] : [])
    .map(safeUrl).filter(Boolean).slice(0, 6);
  const id = createHash("sha256").update(`${sourceName.toLowerCase()}:${sourceId}`).digest("hex").slice(0, 32);
  const depositAmount = row.depositAmount === 0 || row.securityDeposit === 0 ? 0 : null;
  normalized[id] = {
    title, type: allowedTypes.has(type) ? type : "Flat",
    config: cleanText(row.config || row.bhk || "Not specified", 40),
    city: "Hyderabad",
    area: cleanText(row.area || row.locality || row.location || "Hyderabad", 100),
    pincode: cleanText(row.pincode || row.pinCode, 10),
    address: cleanText(row.address || row.landmark, 180),
    rent, furnishing: cleanText(row.furnishing || "Not specified", 40),
    availableFrom: cleanText(row.availableFrom || "Confirm with source", 40),
    description: cleanText(row.description, 1200),
    amenities: Array.isArray(row.amenities) ? row.amenities.map(x => cleanText(x, 40)).filter(Boolean).slice(0, 15) : [],
    images, sourceName, sourceUrl, sourceId,
    depositAmount,
    zeroDepositAccepted: row.zeroDepositAccepted === true || depositAmount === 0,
    verified: false, status: "active", isExternal: true,
    sourceUpdatedAt: updatedAt || null, syncedAt: now
  };
}

await db.ref("externalListings").set(normalized);
console.log(`Synced ${Object.keys(normalized).length} active Hyderabad partner listings (from ${rows.length} feed rows).`);
