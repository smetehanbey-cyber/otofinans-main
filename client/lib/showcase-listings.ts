import { supabase } from "./supabase";
import { supabaseKey, supabaseUrl } from "@shared/supabase-public";

export type Listing = {
  key: string;
  listing_number: string;
  vehicle: string;
  image_url: string;
  thumbnail_url?: string;
};

const originals: Listing[] = [
  ["1339223539", "2011 Volkswagen Touareg"],
  ["1345559403", "2011 BMW X5"],
  ["1350947810", "2021 Fiat Egea"],
  ["1350995573", "2015 Volkswagen Polo"],
  ["1351066847", "2016 Peugeot 3008"],
].map(([number, vehicle]) => ({
  key: "00000000-0000-4000-8000-" + number.padStart(12, "0"),
  listing_number: number,
  vehicle,
  image_url: "/assets/vehicle-listings/" + number + ".jpg",
}));

function selectListings() {
  return supabase.from("vehicle_showcase").select("key, listing_number, vehicle, image_url");
}

async function loadLegacyListings() {
  const { data, error } = await selectListings()
    .order("created_at", { ascending: false }).order("original_position", { nullsFirst: false }).order("key");
  if (!error) return data;
  if (error.code === "PGRST205" || error.code === "42P01") return originals;
  if (error.code !== "42703" || !error.message.includes("original_position")) throw error;

  // Before original_position existed the database held only overrides and uploads.
  const legacy = await selectListings().order("created_at", { ascending: false }).order("key");
  if (legacy.error) throw legacy.error;
  const overrides = new Map(legacy.data.map((row) => [row.key, row]));
  const originalCards = originals.map((row) => {
    const saved = overrides.get(row.key);
    overrides.delete(row.key);
    return saved ?? row;
  });
  return [...overrides.values(), ...originalCards];
}

type CatalogCard = Omit<Listing, "image_url" | "thumbnail_url"> & {
  image_revision: string;
  original_path: string | null;
  thumbnail_path: string | null;
};

export async function loadShowcaseListings(signal?: AbortSignal): Promise<Listing[]> {
  const query = new URLSearchParams({
    select: "key,listing_number,vehicle,image_revision,original_path,thumbnail_path",
    order: "created_at.desc,key.asc",
  });
  const response = await fetch(supabaseUrl + "/rest/v1/showcase_catalog?" + query, {
    headers: { apikey: supabaseKey }, signal,
  });
  if (!response.ok) {
    const error = await response.json();
    if (error.code === "PGRST205" || error.code === "42P01") return loadLegacyListings();
    throw error;
  }
  const rows: CatalogCard[] = await response.json();
  return rows.map(({ key, vehicle, listing_number, image_revision, original_path, thumbnail_path }) => {
    const base = supabaseUrl + "/functions/v1/api/showcase-image/" + key + "/" + image_revision;
    return { key, vehicle, listing_number, image_url: original_path ?? base + "/full",
      thumbnail_url: thumbnail_path ?? base + "/preview" };
  });
}

export async function makeShowcasePreview(file: File) {
  const url = URL.createObjectURL(file);
  try {
    const photo = new Image();
    photo.src = url;
    await photo.decode();
    const scale = Math.min(1, 480 / photo.naturalWidth, 600 / photo.naturalHeight);
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(photo.naturalWidth * scale));
    canvas.height = Math.max(1, Math.round(photo.naturalHeight * scale));
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("Preview unavailable");
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(photo, 0, 0, canvas.width, canvas.height);
    const preview = canvas.toDataURL("image/webp", 0.84);
    return preview.startsWith("data:image/webp;") ? preview : canvas.toDataURL("image/jpeg", 0.86);
  } finally {
    URL.revokeObjectURL(url);
  }
}
