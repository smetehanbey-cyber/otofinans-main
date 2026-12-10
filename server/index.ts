import "dotenv/config";
import express from "express";
import cors from "cors";
import { handleDemo } from "./routes/demo";
import { handleMarketData } from "./routes/market-data";
import { handleShowcaseImage } from "./routes/showcase-image";
import { handleInstagramPosts } from "./routes/instagram-posts";
import { handlePaymentSchedulePNG } from "./routes/payment-schedule-png";

export function createServer() {
  const app = express();

  // Middleware
  app.use(cors({ exposedHeaders: ["X-Market-Date"] }));
  app.use(express.json());
  app.use(express.urlencoded({ extended: true }));

  // Example API routes
  app.get("/api/ping", (_req, res) => {
    const ping = process.env.PING_MESSAGE ?? "ping";
    res.json({ message: ping });
  });

  app.get("/api/demo", handleDemo);
  app.get("/api/market-data", handleMarketData);
  app.get("/api/showcase-image/:key/:revision/:size", handleShowcaseImage);
  app.get("/api/instagram-posts", handleInstagramPosts);
  app.post("/api/payment-schedule-png", handlePaymentSchedulePNG);

  return app;
}
