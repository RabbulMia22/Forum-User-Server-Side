const express = require('express');
const cors = require('cors');
const dotenv = require('dotenv');
dotenv.config();
const { MongoClient, ServerApiVersion, ObjectId } = require('mongodb');
const multer = require('multer');
const { CloudinaryStorage } = require('multer-storage-cloudinary');
const cloudinaryLib = require('cloudinary').v2;
const stripe = require("stripe")(process.env.STRIPE_SECRET_KEY);
const admin = require("firebase-admin");
const cookieParser = require('cookie-parser');
const jwt = require('jsonwebtoken');


const decodedKey = Buffer.from(process.env.FIRE_BASE_KEY, 'base64').toString('utf8');
const serviceAccount = JSON.parse(decodedKey);

const app = express();
app.use(cors({
  origin: ['https://forum-f0e96.web.app', 'http://localhost:5173',],
  credentials: true
}));
app.use(express.json());
app.use(cookieParser());


admin.initializeApp({
  credential: admin.credential.cert(serviceAccount)
});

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
    // await client.connect();
    // await client.db('admin').command({ ping: 1 });
    // console.log('✅ Connected to MongoDB');

    const userCollection = client.db('Forum-Chat').collection('forum-users');
    const commentCollection = client.db('Forum-Chat').collection('comments');
    const membershipCollection = client.db('Forum-Chat').collection('memberships');
    const usersProfileCollection = client.db('Forum-Chat').collection('users-profile');
    const annoucementCollection = client.db('Forum-Chat').collection('announcements');
    const reportCollection = client.db('Forum-Chat').collection('reports');
    const tagsCollection = client.db('Forum-Chat').collection('tags');
    const profilePhoto = client.db('Forum-Chat').collection('profile-photo');

    const verifyToken = async (req, res, next) => {
      try {
        // Check for token in Authorization header (Bearer ...)
        let token = null;

        const authHeader = req.headers.authorization;
        if (authHeader?.startsWith("Bearer ")) {
          token = authHeader.split(" ")[1];
        }

        // Fallback: Check for token in cookies
        if (!token && req.cookies?.token) {
          token = req.cookies.token;
        }

        // If no token is found
        if (!token) {
          return res.status(401).json({ error: "Unauthorized access - Token missing" });
        }

        // Verify token using Firebase Admin SDK
        const decoded = await admin.auth().verifyIdToken(token);
        req.user = decoded; // Save decoded user data to request
        next(); // Continue to next middleware or route
      } catch (error) {
        console.error("Token verification failed:", error.message);
        return res.status(403).json({ error: "Forbidden - Invalid or expired token" });
      }
    };


    const verifyAdmin = async (req, res, next) => {
      try {
        const email = req.user?.email;

        if (!email) {
          return res.status(403).json({ message: 'Unauthorized - No email found in token' });
        }

        const user = await usersProfileCollection.findOne({ email });

        if (!user) {
          return res.status(404).json({ message: 'User not found' });
        }

        if (user.role !== 'admin') {
          return res.status(403).json({ message: 'Access denied - Admins only' });
        }

        // All good, proceed
        next();
      } catch (error) {
        console.error('Error verifying admin:', error.message);
        res.status(500).json({ message: 'Server error while verifying admin' });
      }
    };

    // Upload image route
    app.post('/upload-image', upload.single('image'), (req, res) => {
      res.send({ imageUrl: req.file.path });
    });

    // Create post
    app.post('/users/posts', verifyToken, async (req, res) => {
      const post = req.body;
      post.createdAt = new Date();
      const result = await userCollection.insertOne(post);
      res.send(result);
    });

    // Get paginated posts (5 per page), sorted newest first
    app.get('/posts', async (req, res) => {
      const page = parseInt(req.query.page) || 1;
      const limit = 6;
      const skip = (page - 1) * limit;

      const posts = await userCollection
        .find({})
        .sort({ createdAt: -1 })
        .skip(skip)
        .limit(limit)
        .toArray();

      const totalCount = await userCollection.countDocuments();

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
    // Example: in server.js or routes/posts.js
    app.get('/posts/count', async (req, res) => {
      const email = req.query.email;
      if (!email) return res.status(400).send({ message: 'Email is required' });
      const count = await userCollection.countDocuments({ authorEmail: email });
      res.send({ count });
    });

    app.get('/comments/:id', async (req, res) => {
      const postId = req.params.id;
      const comments = await commentCollection
        .find({ postId })
        .sort({ createdAt: -1 })
        .toArray();
      res.send(comments);
    });
    //Repost post 
    app.post('/reports', verifyToken, async (req, res) => {
      const report = req.body;

      report.createdAt = new Date();

      try {
        const result = await reportCollection.insertOne(report);
        res.send({ success: true, insertedId: result.insertedId });
      } catch (err) {
        console.error('Error saving report:', err);
        res.status(500).send({ error: 'Failed to save report' });
      }
    });


    // GET all reports for admin review
    app.get('/reports', async (req, res) => {
      try {
        const reports = await reportCollection.find({}).sort({ createdAt: -1 }).toArray();
        res.send(reports);
      } catch (err) {
        console.error('Error fetching reports:', err);
        res.status(500).send({ error: 'Failed to fetch reports' });
      }
    });
    // PATCH report to mark as resolved, or delete reported content
    app.patch('/reports/:id/action', verifyToken, verifyAdmin, async (req, res) => {
      const reportId = req.params.id;
      const { action } = req.body;

      if (!action) {
        return res.status(400).send({ error: 'Action is required' });
      }

      try {
        if (action === 'delete_comment') {
          // Find the report first, get commentId, delete comment from comments collection
          const report = await reportCollection.findOne({ _id: new ObjectId(reportId) });
          if (!report) return res.status(404).send({ error: 'Report not found' });

          await commentCollection.deleteOne({ _id: new ObjectId(report.commentId) });
          // Optionally, update or delete report as well
        }

        // other actions...

        res.send({ message: 'Action performed successfully' });
      } catch (err) {
        console.error(err);
        res.status(500).send({ error: 'Server error' });
      }
    });


    app.get('/posts/search', async (req, res) => {
      const tag = req.query.tag;
      if (!tag) return res.status(400).send({ message: 'Tag is required' });

      const posts = await userCollection.find({ tag }).toArray();
      res.send(posts);
    });

    // Vote increase/decrease

    app.patch('/posts/vote/:id', verifyToken, async (req, res) => {
      console.log("token", req.decoded);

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

    app.post("/posts/membership", verifyToken, async (req, res) => {
      const post = req.body;

      try {
        const result = await membershipCollection.insertOne(post);
        res.send(result);
      } catch (err) {
        console.error('Failed to create post:', err);
        res.status(500).send({ error: 'Failed to create post' });
      }
    });

    app.get('/users', async (req, res) => {
      const email = req.query.email;

      const start = Date.now();

      try {
        const user = await userCollection.findOne({ email });

        if (!user) {
          return res.status(404).send({ message: 'User not found' });
        }

        res.send(user);
      } catch (err) {
        console.error('Error fetching user:', err);
        res.status(500).send({ message: 'Internal server error' });
      }
    });
    // Admin
    // Corrected backend route
    app.get("/users/search", async (req, res) => {
      const emailQuery = req.query.email;

      if (!emailQuery) {
        return res.status(400).send({ message: "Missing email query" });
      }

      const regex = new RegExp(emailQuery, "i");

      try {
        const users = await usersProfileCollection
          .find({ email: { $regex: regex } }) // ✅ correct field
          .project({ email: 1, createdAt: 1, role: 1 }) // ✅ correct projection
          .limit(10)
          .toArray();

        res.send(users);
      } catch (error) {
        console.error("Error searching users", error);
        res.status(500).send({ message: "Error searching users" });
      }
    });



    app.get('/users/role', async (req, res) => {
      const email = req.query.email;
      if (!email) return res.status(400).send({ message: 'Email is required' });

      try {
        const user = await usersProfileCollection.findOne({ email });
        if (!user) return res.status(404).send({ message: 'User not found' });

        res.send({ role: user.role || 'user' });
      } catch (error) {
        console.error('Error getting user role:', error);
        res.status(500).send({ message: 'Failed to get role' });
      }
    });

    app.patch("/users/:id/role", verifyToken, verifyAdmin, async (req, res) => {
      const { id } = req.params;
      const { role } = req.body;


      if (!["admin", "user"].includes(role)) {
        return res.status(400).send({ message: "Invalid role" });
      }

      try {
        const result = await usersProfileCollection.updateOne(
          { _id: new ObjectId(id) },
          { $set: { role } }
        );

        if (result.matchedCount === 0) {
          return res.status(404).send({ message: "User not found" });
        }

        res.send({ message: `User role updated to ${role}`, result });
      } catch (error) {
        console.error("Error updating user role", error);
        res.status(500).send({ message: "Failed to update user role", error: error.message });
      }
    });
    // Upsert user profile (add new or update existing)
    app.post('/users/profile', async (req, res) => {
      const user = req.body;

      if (!user.email) {
        return res.status(400).send({ message: 'Email is required' });
      }

      try {
        const existingUser = await usersProfileCollection.findOne({ email: user.email });

        if (existingUser) {
          return res.status(200).send({ message: 'User already exists, no changes made.' });
        }

        const result = await usersProfileCollection.insertOne({
          displayName: user.displayName || '',
          email: user.email,
          badge: user.badge || 'Bronze Badge',
          membership: user.membership ?? 'No Membership',
          role: user.role || 'user',
          imageUrl: user.imageUrl || null,
          createdAt: new Date(),
        });

        res.send({
          message: 'New user profile created',
          result,
        });

      } catch (error) {
        console.error('Error creating user profile:', error);
        res.status(500).send({ message: 'Internal server error' });
      }
    });


    // user Profile Posts
    app.get("/posts/user", async (req, res) => {
      try {
        const email = req.query.email;
        const limit = parseInt(req.query.limit) || 3;

        if (!email) {
          return res.status(400).json({ message: "Email is required." });
        }

        const posts = await userCollection
          .find({ authorEmail: email })
          .sort({ createdAt: -1 }) // Newest first
          .limit(limit)
          .toArray();

        res.json(posts);
      } catch (error) {
        console.error("Error fetching user posts:", error);
        res.status(500).json({ message: "Server error" });
      }
    });

    // GET user profile by email
    app.get('/users/profile', async (req, res) => {
      const email = req.query.email;
      if (!email) return res.status(400).send({ message: 'Email required' });

      try {
        const user = await usersProfileCollection.findOne({
          email: { $regex: new RegExp(`^${email}$`, "i") },
        });

        if (!user) {
          return res.status(404).send({ message: 'User not found' });
        }

        res.send(user);
      } catch (error) {
        console.error("GET /users/profile failed:", error);
        res.status(500).send({ message: "Server error" });
      }
    });

    app.get('/allprofile', async (req, res) => {
      try {
        const profiles = await usersProfileCollection.find().toArray();
        res.send(profiles);
      } catch (error) {
        res.status(500).send({ message: 'Failed to fetch profiles', error });
      }
    });


    //Get admin profile by email
    app.get('/users/admin-profile', verifyToken, verifyAdmin, async (req, res) => {
      const email = req.query.email;


      if (!email) {
        return res.status(400).send({ message: 'Email is required' });
      }

      try {
        const profile = await usersProfileCollection.findOne({
          email: { $regex: `^${email.trim()}$`, $options: 'i' }
        });

        res.send(profile);

      } catch (err) {
        console.error('Error fetching admin profile:', err);
        res.status(500).send({ message: 'Internal server error' });
      }
    });

    // Annoucements api
    app.post('/announcements', async (req, res) => {
      const announcement = req.body;
      announcement.read = false;
      announcement.createdAt = new Date();

      try {
        const result = await annoucementCollection.insertOne(announcement);
        res.send(result);
      } catch (err) {
        console.error('Failed to create announcement:', err);
        res.status(500).send({ error: 'Failed to create announcement' });
      }
    });

    app.get('/announcements', async (req, res) => {
      const announcements = await annoucementCollection
        .find({})
        .sort({ createdAt: -1 }) // Newest first
        .toArray();

      res.send(announcements);
    });
    app.patch('/announcements/:id/read', async (req, res) => {
      const id = req.params.id;

      const result = await annoucementCollection.updateOne(
        { _id: new ObjectId(id) },
        { $set: { read: true } }
      );

      res.send(result);
    });

    app.get('/announcements/:id', async (req, res) => {
      const id = req.params.id;

      const announcement = await annoucementCollection.findOne({ _id: new ObjectId(id) });
      if (!announcement) return res.status(404).send({ message: 'Announcement not found' });
      res.send(announcement);
    });

    app.get('/posts/:id', async (req, res) => {
      const id = req.params.id;
      try {
        const post = await userCollection.findOne({ _id: new ObjectId(id) }); // ✅ Correct collection
        if (!post) return res.status(404).send({ message: 'Post not found' });
        res.send(post);
      } catch (error) {
        res.status(400).send({ message: 'Invalid post id' });
      }
    });

    // Optional: Get all posts (no pagination)
    app.get('/users/posts', async (req, res) => {
      const posts = await userCollection.find({}).toArray();
      res.send(posts);
    });

    app.post('/users/profile-image', async (req, res) => {
      const { email, imageUrl } = req.body;

      if (!email || !imageUrl) {
        return res.status(400).send({ message: 'Email and imageUrl are required' });
      }

      try {
        // Update if user profile already exists, or insert new
        const result = await profilePhoto.updateOne(
          { email },
          { $set: { imageUrl } },
          { upsert: true }
        );

        res.send({ message: 'Profile image saved successfully', result });
      } catch (error) {
        console.error('Error saving profile image:', error);
        res.status(500).send({ message: 'Internal server error' });
      }
    });
    


    app.get('/users/profile-image', async (req, res) => {
      const email = req.query.email;

      if (!email) {
        return res.status(400).send({ message: 'Email is required in query params' });
      }

      try {
        const user = await profilePhoto.findOne(
          { email },
          { projection: { imageUrl: 1, _id: 0 } }
        );

        if (!user || !user.imageUrl) {
          return res.status(404).send({ message: 'Profile image not found' });
        }

        res.send({ imageUrl: user.imageUrl });
      } catch (error) {
        console.error('Error fetching profile image:', error);
        res.status(500).send({ message: 'Internal server error' });
      }
    });


    app.get('/allusers', async (req, res) => {
      const users = await usersProfileCollection.find({}).toArray();
      res.send(users);
    });

    app.get('/site-stats', async (req, res) => {
      const usersCount = await usersProfileCollection.estimatedDocumentCount();
      const postsCount = await userCollection.estimatedDocumentCount();
      const commentsCount = await commentCollection.estimatedDocumentCount();

      res.send({ usersCount, postsCount, commentsCount });
    });

    app.post('/tags', async (req, res) => {
      const { name } = req.body;
      if (!name) return res.status(400).send({ message: 'Tag name required' });

      const existing = await tagsCollection.findOne({ name });
      if (existing) return res.status(409).send({ message: 'Tag already exists' });

      const result = await tagsCollection.insertOne({ name });
      res.send({ insertedId: result.insertedId });
    });

    app.get('/tags', async (req, res) => {
      const tags = await tagsCollection.find().toArray();
      res.send(tags);
    });

    app.patch('/activeUsers/:id', async (req, res) => {
      const id = req.params.id;
      const { isActive } = req.body;

      try {
        const result = await usersProfileCollection.updateOne(
          { _id: new ObjectId(id) },
          { $set: { isActive } }
        );

        if (result.matchedCount === 0) {
          return res.status(404).send({ message: 'User not found' });
        }

        res.send({ message: 'User status updated', result });
      } catch (err) {
        console.error('Error updating user status:', err);
        res.status(500).send({ message: 'Internal server error' });
      }
    });

    app.post('/create-payment-intent', async (req, res) => {
      const { amount, currency } = req.body;

      try {
        const paymentIntent = await stripe.paymentIntents.create({
          amount: amount, // ✅ This must be an integer (e.g., 500 for $5)
          currency: currency || 'usd',
          payment_method_types: ['card'],
        });

        res.send({
          clientSecret: paymentIntent.client_secret,
        });
      } catch (error) {
        console.error('Stripe error:', error.message);
        res.status(500).send({ error: error.message });
      }
    });
    // POST /users/profile

    // PATCH /users/membership?email=...
    app.patch("/users/membership", async (req, res) => {
      const email = req.query.email;
      console.log("Updating membership for:", email);

      if (!email) {
        return res.status(400).send({ message: "Email is required" });
      }

      const result = await usersProfileCollection.updateOne(
        { email: { $regex: new RegExp(`^${email}$`, 'i') } }, // case-insensitive match
        {
          $set:
          {
            badge: "Gold Badge",
            membership: 'Gold Membership',
          }
        }
      );

      if (result.matchedCount === 0) {
        return res.status(404).send({ message: "User not found." });
      }

      res.send({ message: "Membership updated", result });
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