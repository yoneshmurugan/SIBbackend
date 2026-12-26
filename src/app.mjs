import express from "express";
import cookieParser from "cookie-parser";
import cors from "cors";
import dotenv from "dotenv";
import morgan from "morgan";
import path from "path";
import { fileURLToPath } from "url";

import connectDB from "./utils/mongo_connection.mjs";
import { authenticateCookie } from "./middlewares.mjs";
import startCronJobs from "./utils/cronJobs.mjs";
import { securityHeaders } from "./utils/httpHelpers.mjs";
import CronRouter from "./pages/cron/cronRoute.mjs";
import admin from "./pages/Auth/firebase.mjs";

import authRoutes from "./pages/Auth/routes.mjs";
import AdminRouter from "./pages/admin/AdminRoute.mjs";
import ChapterRouter from "./pages/chapter/MainRoute.mjs";
import ProfileRouter from "./pages/profile/profileRoute.mjs";
import MeetingRouter from "./pages/meetings/meetingRoute.mjs";
import slipsRouter from "./pages/slips/slipsRoute.mjs";
import MemberRouter from "./pages/members/memberRoute.mjs";
import EventRouter from "./pages/events/eventRoute.mjs";
import DashboardRouter from "./pages/dashboard/dashboardRoute.mjs";
import NotificationRouter from "./pages/notifications/notificationRoute.mjs";
import ActivityRouter from "./pages/activity/activityRoute.mjs";
import Public from "./pages/public/public.mjs";
import Galery from "./pages/galery/galeryRoute.mjs";
import GamificationRouter from "./pages/dashboard/GamificationRoute.mjs";

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
app.set("trust proxy", 1);
app.disable("x-powered-by");

const baseAllowedOrigins = [
  "https://www.senguntharinbusiness.in",
  "https://senguntharinbusiness.in",
  "https://www.senguntharinbusiness.com",
  "https://senguntharinbusiness.com",
  "https://localhost",
  "http://localhost",
  "capacitor://localhost",
];
if (process.env.NODE_ENV !== "production") {
  baseAllowedOrigins.push("http://localhost:5173");
}
const envAllowedOrigins = (process.env.ALLOWED_ORIGINS || "")
  .split(",")
  .map((o) => o.trim())
  .filter(Boolean);
const allowedOrigins = [...new Set([...baseAllowedOrigins, ...envAllowedOrigins])];

const corsOptions = {
  origin: (origin, callback) => {
    if (!origin || allowedOrigins.includes(origin)) {
      callback(null, true);
    } else {
      const err = new Error("Not allowed by CORS");
      err.status = 403;
      callback(err);
    }
  },
  credentials: true,
  maxAge: 86400,
};

if (process.env.NODE_ENV !== "production") {
  app.use(morgan("dev"));
}
app.use(securityHeaders);
app.use(express.json({ limit: "2mb" }));
app.use(cookieParser());
app.use(cors(corsOptions));

app.get("/favicon.ico", (_req, res) => res.status(204).end());

app.get("/", (_req, res) => {
  res.status(200).sendFile(path.join(__dirname, "index.html"));
});

app.use(async (req, res, next) => {
  if (req.method === "OPTIONS") {
    return next();
  }
  try {
    await connectDB();
    return next();
  } catch (_err) {
    return res.status(503).json({ error: "Database temporarily unavailable" });
  }
});

app.use("/cron", CronRouter);
app.use("/public", Public);
app.use("/auth", authRoutes);
app.use("/gallery", Galery);

app.use(authenticateCookie);

app.get("/authenticate", async (req, res) => {
  let sessionCookie = req.cookies?.session;
  if (!sessionCookie && req.headers?.authorization?.startsWith("Bearer ")) {
    sessionCookie = req.headers.authorization.split("Bearer ")[1]?.trim();
  }
  if (typeof sessionCookie === "string") {
    sessionCookie = sessionCookie.trim();
  }
  if (!sessionCookie) {
    return res.status(401).json({ message: "Unauthorized", error: "Authentication required" });
  }
  try {
    await admin.auth().verifySessionCookie(sessionCookie, true);
  } catch (err) {
    const errorMsg = process.env.NODE_ENV === "production"
      ? "Invalid or revoked session"
      : (err.message || "Invalid or revoked session");
    return res.status(401).json({ message: "Unauthorized", error: errorMsg });
  }
  const admins = (process.env.ADMIN_UIDS || "")
    .split(",")
    .map((id) => id.trim())
    .filter(Boolean);
  const isAdmin = admins.includes(String(req.uid || "").trim());
  res.status(200).json({ message: "Authenticated", user: req.user, isAdmin });
});

app.use("/admin", AdminRouter);
app.use("/chapter", ChapterRouter);
app.use("/profile", ProfileRouter);
app.use("/meeting", MeetingRouter);
app.use("/slips", slipsRouter);
app.use("/member", MemberRouter);
app.use("/event", EventRouter);
app.use("/dashboard", DashboardRouter);
app.use("/notification", NotificationRouter);
app.use("/activity", ActivityRouter);
app.use("/gamification", GamificationRouter);

app.use((_req, res) => {
  res.status(404).json({ error: "Route not found" });
});

app.use((err, _req, res, next) => {
  if (res.headersSent) {
    return next(err);
  }
  const status = err.status || 500;
  console.error("Error:", err.message);
  const message =
    process.env.NODE_ENV === "production" && status >= 500
      ? "Internal Server Error"
      : err.message || "Internal Server Error";
  res.status(status).json({ error: message });
});

const PORT = process.env.PORT || 4000;
if (!process.env.VERCEL) {
  connectDB()
    .then(() => {
      startCronJobs();
    })
    .catch((err) => {
      console.error("Initial MongoDB connection failed:", err.message);
    });
  app.listen(PORT, () => console.log(`Server running on port ${PORT}`));
}

export default app;
