import { MongoClient } from "mongodb";
import envConfig from "./envConfig.js";

let client;
let db;

export async function connectToMongoDB() {
  if (db) {
    return db;
  }

  if (!envConfig.MONGODB_URL) {
    throw new Error("MONGO_URI is required to connect to MongoDB");
  }

  try {
    client = new MongoClient(envConfig.MONGODB_URL);
    await client.connect();
    db = client.db(envConfig.DB_NAME);
    console.log("Connected to MongoDB");
    return db;
  } catch (err) {
    console.error("MongoDB connection failed:", err.message);
    throw err;
  }
}

export const getDB = () => {
  if (!db) {
    throw new Error("Database is not connected");
  }

  return db;
};

export async function disconnectFromMongoDB() {
  if (client) {
    await client.close();
    client = null;
    db = null;
  }
}