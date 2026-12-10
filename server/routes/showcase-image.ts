import type { RequestHandler } from "express";
import { Buffer } from "node:buffer";
import { supabaseKey, supabaseUrl } from "../../shared/supabase-public";

const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

export const handleShowcaseImage: RequestHandler = async (req, res) => {
  const { key, revision, size } = req.params;
  if (!uuid.test(String(key)) || !uuid.test(String(revision)) || !["full", "preview"].includes(String(size))) {
    res.sendStatus(404);
    return;
  }
  const endpoint = new URL("/rest/v1/vehicle_showcase", supabaseUrl);
  endpoint.searchParams.set("key", "eq." + key);
  endpoint.searchParams.set("image_revision", "eq." + revision);
  const read = async (column: "image_url" | "thumbnail") => {
    endpoint.searchParams.set("select", column);
    const response = await fetch(endpoint, { headers: { apikey: supabaseKey }, signal: AbortSignal.timeout(12000) });
    if (!response.ok) throw new Error("Showcase image read failed");
    const [row] = await response.json();
    return row?.[column] as string | null | undefined;
  };
  try {
    let image = await read(size === "preview" ? "thumbnail" : "image_url");
    if (image === null && size === "preview") image = await read("image_url");
    if (!image) { res.sendStatus(404); return; }
    res.set("Cache-Control", "public, max-age=31536000, immutable");
    if (image.startsWith("/assets/")) {
      res.redirect("https://otofinans-global-web.web.app" + image);
      return;
    }
    const comma = image.indexOf(",");
    res.type(image.slice(5, image.indexOf(";"))).send(Buffer.from(image.slice(comma + 1), "base64"));
  } catch {
    res.set("Cache-Control", "no-store").sendStatus(503);
  }
};
