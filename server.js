import app from "./app.js";
import envConfig from "./Src/Configs/envConfig.js";
import { connectToMongoDB } from "./Src/Configs/dbConfig.js";

app.get("/", (req, res) => {
  res.status(200).json({
    success: true,
    message: "Freshora API is running",
  });
});

async function startServer() {
  try {
    await connectToMongoDB();
    app.listen(envConfig.PORT, () => {
      console.log(`Server is running on port ${envConfig.PORT}`);
    });
  } catch (err) {
    console.error("Failed to start server:", err);
    process.exit(1);
  }
}

startServer();