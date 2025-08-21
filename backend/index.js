// Load environment variables from .env file
require('dotenv').config();

// Import necessary packages
const express = require('express');
const mongoose = require('mongoose');
const cors = require('cors');
const bodyParser = require('body-parser');
const { GoogleGenerativeAI } = require('@google/generative-ai');
const bcrypt = require('bcryptjs'); // For password hashing
const jwt = require('jsonwebtoken'); // For creating JWT tokens
const User = require('./User'); // Your new User model

const { exec } = require('child_process');

// Initialize the Express app
const app = express();

// Set up middleware
app.use(cors());
app.use(bodyParser.json());

// ----------------------------------------------------
// Step 1: Database Connection
// ----------------------------------------------------
const DB_URI = process.env.MONGODB_URI;

if (!DB_URI) {
    console.error('Error: MONGODB_URI is not defined in the .env file.');
    process.exit(1);
}

mongoose.connect(DB_URI)
  .then(() => console.log('Successfully connected to MongoDB'))
  .catch(err => console.error('Could not connect to MongoDB:', err));

const analysisSchema = new mongoose.Schema({
    userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    reviewText: String,
    sentiment: String,
    timestamp: { type: Date, default: Date.now }
});

const Analysis = mongoose.model('Analysis', analysisSchema);

// ----------------------------------------------------
// Step 2: User Authentication Endpoints
// ----------------------------------------------------

// User Registration
app.post('/api/auth/register', async (req, res) => {
    try {
        const { username, password } = req.body;
        if (!username || !password) {
            return res.status(400).json({ message: 'Username and password are required' });
        }

        const hashedPassword = await bcrypt.hash(password, 10);
        const user = new User({ username, password: hashedPassword });
        await user.save();

        res.status(201).json({ message: 'User registered successfully!' });
    } catch (error) {
        if (error.code === 11000) { // MongoDB duplicate key error
            return res.status(409).json({ message: 'Username already exists' });
        }
        console.error('Registration error:', error);
        res.status(500).json({ message: 'Internal server error' });
    }
});

// User Login
app.post('/api/auth/login', async (req, res) => {
    try {
        const { username, password } = req.body;
        if (!username || !password) {
            return res.status(400).json({ message: 'Username and password are required' });
        }

        const user = await User.findOne({ username });
        if (!user) {
            return res.status(401).json({ message: 'Invalid credentials' });
        }

        const isMatch = await bcrypt.compare(password, user.password);
        if (!isMatch) {
            return res.status(401).json({ message: 'Invalid credentials' });
        }

        const token = jwt.sign({ userId: user._id, username: user.username }, process.env.JWT_SECRET, { expiresIn: '1h' });

        res.status(200).json({ token });
    } catch (error) {
        console.error('Login error:', error);
        res.status(500).json({ message: 'Internal server error' });
    }
});

// Middleware to protect routes
const protect = (req, res, next) => {
    const token = req.header('x-auth-token');
    if (!token) {
        return res.status(401).json({ message: 'No token, authorization denied' });
    }

    try {
        const decoded = jwt.verify(token, process.env.JWT_SECRET);
        req.user = decoded;
        next();
    } catch (error) {
        res.status(401).json({ message: 'Token is not valid' });
    }
};

// ----------------------------------------------------
// Step 3: AI Integration and Web Scraping (Now Protected)
// ----------------------------------------------------
const genAI = new GoogleGenerativeAI(process.env.GEMINI_API_KEY);
const model = genAI.getGenerativeModel({ model: "gemini-1.5-flash" });

app.post('/api/scrape-and-analyze', protect, async (req, res) => {
    try {
        const { url } = req.body;
        if (!url) {
            return res.status(400).json({ error: 'URL input is required' });
        }

        exec(`python ../scraper/reviews_scraper.py "${url}"`, async (error, stdout, stderr) => {
            if (error) {
                return res.status(500).json({ error: 'Failed to scrape reviews' });
            }
            if (stderr) {
                return res.status(500).json({ error: 'Scraping script returned an error' });
            }
            const scrapedData = JSON.parse(stdout);
            const reviews = scrapedData.reviews;

            if (!reviews || reviews.length === 0) {
                return res.status(404).json({ message: 'No reviews found for this product.' });
            }

            let positiveCount = 0;
            let negativeCount = 0;
            let neutralCount = 0;

            for (const review of reviews) {
                const prompt = `Analyze the sentiment of the following e-commerce review. Respond with only a single word: "positive", "negative", or "neutral".\n\nReview: "${review}"`;
                const result = await model.generateContent(prompt);
                const sentiment = result.response.text().trim().toLowerCase();

                if (sentiment === 'positive') { positiveCount++; } 
                else if (sentiment === 'negative') { negativeCount++; } 
                else { neutralCount++; }

                const newAnalysis = new Analysis({
                    userId: req.user.userId,
                    reviewText: review,
                    sentiment: sentiment
                });
                await newAnalysis.save();
            }

            res.status(200).json({
                message: 'Analysis complete',
                summary: {
                    positive: positiveCount,
                    negative: negativeCount,
                    neutral: neutralCount
                },
                totalReviews: reviews.length,
                savedToDb: true
            });
        });
    } catch (error) {
        res.status(500).json({ error: 'Internal Server Error' });
    }
});

// ----------------------------------------------------
// Step 4: Start the Server
// ----------------------------------------------------
const PORT = process.env.PORT || 5000;
app.listen(PORT, () => {
    console.log(`Server is running on port ${PORT}`);
});