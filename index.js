const express = require('express');
const cors = require('cors');
const dotenv = require('dotenv');
dotenv.config();
const { MongoClient, ServerApiVersion } = require('mongodb');
const multer = require('multer');
const { CloudinaryStorage } = require('multer-storage-cloudinary');
const cloudinaryLib = require('cloudinary').v2;

const app = express();
app.use(cors());
app.use(express.json());

// Setup Cloudinary
cloudinaryLib.config({
  cloud_name: process.env.CLOUDINARY_CLOUD_NAME,
  api_key: process.env.CLOUDINARY_API_KEY,
  api_secret: process.env.CLOUDINARY_API_SECRET
});

// Multer-Cloudinary storage
const storage = new CloudinaryStorage({
  cloudinary: cloudinaryLib,
  params: {
    folder: 'forum-posts',
    allowed_formats: ['jpg', 'jpeg', 'png']
  }
});
const upload = multer({ storage });

// Basic route
app.get("/", (req, res) => {
  res.send("Welcome to the Final Assignment Server!");
});

// MongoDB setup
const uri = `mongodb+srv://${process.env.DB_USERNAME}:${process.env.DB_PASSWORD}@usercluster.ol4exsn.mongodb.net/?retryWrites=true&w=majority&appName=userCluster`;

const client = new MongoClient(uri, {
  serverApi: {
    version: ServerApiVersion.v1,
    strict: true,
    deprecationErrors: true,
  }
});

async function run() {
  try {
    await client.connect();
    await client.db("admin").command({ ping: 1 });
    console.log("✅ Connected to MongoDB");

    const userCollection = client.db("Forum-Chat").collection("forum-users");

    // Add a new post
    app.post("/users/posts", async (req, res) => {
      const user = req.body;
      const result = await userCollection.insertOne(user);
      res.send(result);
    });

    // Get all posts
    app.get("/users/posts", async (req, res) => {
      const posts = await userCollection.find({}).toArray();
      res.send(posts);
    });

    // ✅ Image Upload Endpoint
    app.post("/upload-image", upload.single("image"), (req, res) => {
      res.send({ imageUrl: req.file.path });
    });

  } finally {
    // Do not close connection here
  }
}
run().catch(console.dir);

// Start server
const PORT = process.env.PORT || 3000;
app.listen(PORT, () => {
  console.log(`🚀 Server running on http://localhost:${PORT}`);
});
