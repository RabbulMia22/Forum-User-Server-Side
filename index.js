const express = require('express');
const cors = require('cors');
const dotenv = require('dotenv');
dotenv.config();
const { MongoClient, ServerApiVersion, ObjectId } = require('mongodb');
const multer = require('multer');
const { CloudinaryStorage } = require('multer-storage-cloudinary');
const cloudinaryLib = require('cloudinary').v2;

const app = express();
app.use(cors());
app.use(express.json());

// Cloudinary Config
cloudinaryLib.config({
  cloud_name: process.env.CLOUDINARY_CLOUD_NAME,
  api_key: process.env.CLOUDINARY_API_KEY,
  api_secret: process.env.CLOUDINARY_API_SECRET,
});

// Multer + Cloudinary Setup
const storage = new CloudinaryStorage({
  cloudinary: cloudinaryLib,
  params: {
    folder: 'forum-posts',
    allowed_formats: ['jpg', 'jpeg', 'png'],
  },
});
const upload = multer({ storage });

// Welcome route
app.get('/', (req, res) => {
  res.send('Welcome to the Final Assignment Server!');
});

// MongoDB Connection
const uri = `mongodb+srv://${process.env.DB_USERNAME}:${process.env.DB_PASSWORD}@usercluster.ol4exsn.mongodb.net/?retryWrites=true&w=majority&appName=userCluster`;
const client = new MongoClient(uri, {
  serverApi: {
    version: ServerApiVersion.v1,
    strict: true,
    deprecationErrors: true,
  },
});

async function run() {
  try {
    await client.connect();
    await client.db('admin').command({ ping: 1 });
    console.log('✅ Connected to MongoDB');

    const userCollection = client.db('Forum-Chat').collection('forum-users');
    const commentCollection = client.db('Forum-Chat').collection('comments');

    // Upload image route
    app.post('/upload-image', upload.single('image'), (req, res) => {
      res.send({ imageUrl: req.file.path });
    });

    // Create post
    app.post('/users/posts', async (req, res) => {
      const post = req.body;
      post.createdAt = new Date(); // Add timestamp
      const result = await userCollection.insertOne(post);
      res.send(result);
    });

    // Get paginated posts (5 per page), sorted newest first
    app.get('/posts', async (req, res) => {
      const page = parseInt(req.query.page) || 1;
      const limit = 4;
      const skip = (page - 1) * limit;

      const posts = await userCollection
        .find({})
        .sort({ createdAt: -1 })
        .skip(skip)
        .limit(limit)
        .toArray();

      const totalCount = await userCollection.estimatedDocumentCount();

      res.send({ posts, totalCount });
    });

    // Get popular posts (sorted by vote difference)
    app.get('/posts/popular', async (req, res) => {
      const result = await userCollection
        .aggregate([
          {
            $addFields: {
              voteDifference: { $subtract: ['$upVote', '$downVote'] },
            },
          },
          {
            $sort: { voteDifference: -1 },
          },
        ])
        .toArray();

      res.send(result);
    });

    //Post comments for a specific post
    app.post('/comments/:id', async (req, res) => {
      const postId = req.params.id;
      const comment = req.body; // should include postTitle, user, comment text, etc.

      comment.postId = postId; // Optional: attach postId if needed
      comment.createdAt = new Date(); // Add timestamp

      try {
        const result = await commentCollection.insertOne(comment);
        res.send(result);
      } catch (err) {
        console.error('Failed to insert comment:', err);
        res.status(500).send({ error: 'Failed to post comment' });
      }
    });


    // Count comments per post title
    app.get('/comments/count', async (req, res) => {
      const result = await commentCollection.aggregate([
        {
          $group: {
            _id: '$postId', // ✅ group by postId
            count: { $sum: 1 }
          }
        }
      ]).toArray();

      const countMap = {};
      result.forEach(item => {
        countMap[item._id] = item.count;
      });

      res.send(countMap);
    });

    app.get('/comments/:id', async (req, res) => {
      const postId = req.params.id;
      const comments = await commentCollection
        .find({ postId })
        .sort({ createdAt: -1 })
        .toArray();
      res.send(comments);
    }); 


    app.get('/posts/search', async (req, res) => {
      const tag = req.query.tag;
      const posts = await userCollection
        .find({ tag: { $regex: new RegExp(tag, 'i') } }) // case-insensitive
        .toArray();
      res.send(posts);
    });

    // Vote increase/decrease

    app.patch('/posts/vote/:id', async (req, res) => {
      const postId = req.params.id;
      const { type, value } = req.body; // expected: type = 'upVote' | 'downVote', value = 1 or -1

      if (!['upVote', 'downVote'].includes(type) || ![1, -1].includes(value)) {
        return res.status(400).send({ error: 'Invalid vote request' });
      }

      const result = await userCollection.updateOne(
        { _id: new ObjectId(postId) },
        { $inc: { [type]: value } }
      );

      res.send(result);
    });



    // Optional: Get all posts (no pagination)
    app.get('/users/posts', async (req, res) => {
      const posts = await userCollection.find({}).toArray();
      res.send(posts);
    });
  } finally {
    // Keep connection open
  }
}
run().catch(console.dir);

const PORT = process.env.PORT || 3000;
app.listen(PORT, () => {
  console.log(`🚀 Server running on http://localhost:${PORT}`);
});
