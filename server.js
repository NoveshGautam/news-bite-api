
require('dotenv').config();
const express = require('express');
const cors = require('cors');
const axios = require('axios');
const mongoose = require('mongoose');
const { GoogleGenerativeAI } = require("@google/generative-ai");

const app = express();
const PORT = process.env.PORT || 5000;

app.use(cors());
app.use(express.json());

// 1. Connect to Database
mongoose.connect(process.env.MONGO_URI)
    .then(() => console.log('✅ Successfully connected to MongoDB!'))
    .catch((error) => console.log('❌ Error connecting to MongoDB:', error));

// 2. Define what a "Summary" looks like in the database
const summarySchema = new mongoose.Schema({
    topic: { type: String, required: true, lowercase: true, unique: true },
    text: { type: String, required: true },
    createdAt: { type: Date, default: Date.now, expires: '1h' } // Automatically deletes after 1 hour!
});
const Summary = mongoose.model('Summary', summarySchema);


console.log("TESTING NEWS KEY:", process.env.NEWS_API_KEY ? "FOUND IT" : "MISSING");
console.log("TESTING GEMINI KEY:", process.env.GEMINI_API_KEY ? "FOUND IT" : "MISSING");
const genAI = new GoogleGenerativeAI(process.env.GEMINI_API_KEY);

// 3. The Core Endpoint (Now with Memory!)
app.get('/api/news', async (req, res) => {
    const topic = req.query.topic;
    
    if (!topic) {
        return res.status(400).json({ error: "Please provide a topic. Example: /api/news?topic=Tesla" });
    }

    try {
        // STEP A: Check the database memory FIRST
        const lowerTopic = topic.toLowerCase();
        console.log(`Checking memory for: ${lowerTopic}...`);
        
        const existingSummary = await Summary.findOne({ topic: lowerTopic });
        
        if (existingSummary) {
            console.log("⚡ Found in database! Skipping the AI.");
            return res.json({ 
                topic: existingSummary.topic,
                summary: existingSummary.text,
                source: "database-cache"
            });
        }

        // STEP B: If not in memory, fetch news and ask AI
        console.log(`Not in memory. Fetching live news for: ${lowerTopic}...`);
        const newsResponse = await axios.get(`https://newsapi.org/v2/everything?q=${topic}&sortBy=publishedAt&pageSize=3&language=en&apiKey=${process.env.NEWS_API_KEY}`);
        const articles = newsResponse.data.articles;
        
        if (articles.length === 0) {
             return res.json({ topic: topic, summary: "No recent news found for this topic." });
        }

        let newsContentToSummarize = "";
        articles.forEach(article => {
            newsContentToSummarize += `Title: ${article.title}. Description: ${article.description} \n`;
        });

        console.log("Asking AI to summarize...");
        const aiModel = genAI.getGenerativeModel({ model: "gemini-flash-latest" });
        const prompt = `You are a professional news summarizer. Read these recent news headlines and descriptions about '${topic}' and write a single, clean, two-sentence summary of what is happening right now. Do not use filler words. \n\nNews Data:\n${newsContentToSummarize}`;
        
        const aiResult = await aiModel.generateContent(prompt);
        const finalSummary = aiResult.response.text().trim();

        // STEP C: Save the new summary to the database!
        const newDBSummary = new Summary({
            topic: lowerTopic,
            text: finalSummary
        });
        await newDBSummary.save();
        console.log("💾 Saved new summary to the database!");

        // Return to user
        res.json({ 
            topic: topic,
            summary: finalSummary,
            source: "ai-generated"
        });

    } catch (error) {
        console.error("Error:", error.message);
        res.status(500).json({ error: "Something went wrong while fetching or summarizing the news." });
    }
});

app.listen(PORT, () => {
    console.log(`Server is running on http://localhost:${PORT}`);
});

















