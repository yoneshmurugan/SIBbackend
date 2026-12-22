import mongoose from "mongoose";
import dotenv from "dotenv";

dotenv.config();

const cached = (globalThis.__sibMongooseCache ??= {
  conn: null,
  promise: null,
});

async function connectDB() {
  if (mongoose.connection.readyState === 1) {
    cached.conn = mongoose.connection;
    return cached.conn;
  }

  if (!process.env.MONGODB_URL) {
    throw new Error("MONGODB_URL environment variable is not set");
  }

  if (!cached.promise) {
    cached.promise = mongoose
      .connect(process.env.MONGODB_URL, {
        maxPoolSize: 10,
        minPoolSize: 0,
        serverSelectionTimeoutMS: 5000,
        autoIndex: process.env.NODE_ENV !== "production",
      })
      .then((mongooseInstance) => {
        console.log("MongoDB connected successfully");
        cached.conn = mongooseInstance.connection;
        cached.promise = null;
        return cached.conn;
      })
      .catch((error) => {
        cached.conn = null;
        cached.promise = null;
        console.error("MongoDB connection error:", error.message);
        throw error;
      });
  }

  const pending = cached.promise;
  return await pending;
}

export default connectDB;