import { supabase } from "./supabase";

export type Listing = {
  key: string;
  listing_number: string;
  vehicle: string;
  image_url: string;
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

export async function loadShowcaseListings() {
  const { data, error } = await selectListings()
    .order("original_position", { nullsFirst: false }).order("created_at").order("key");
  if (!error) return data;
  if (error.code === "PGRST205" || error.code === "42P01") return originals;
  if (error.code !== "42703" || !error.message.includes("original_position")) throw error;

  // Before original_position existed the database held only overrides and uploads.
  const legacy = await selectListings().order("created_at").order("key");
  if (legacy.error) throw legacy.error;
  const overrides = new Map(legacy.data.map((row) => [row.key, row]));
  const originalCards = originals.map((row) => {
    const saved = overrides.get(row.key);
    overrides.delete(row.key);
    return saved ?? row;
  });
  return [...originalCards, ...overrides.values()];
}
