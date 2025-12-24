// server.js - Enhanced Backend
import express from "express";
import fetch from "node-fetch";
import cors from "cors";
import compression from "compression";

const app = express();
app.use(cors());
app.use(compression());
app.use(express.json());

const IPTV_URL = "https://iptv-org.github.io/iptv/index.m3u";
const CACHE_DURATION = 5 * 60 * 1000; // 5 minutes

let channelCache = {
  data: [],
  timestamp: 0
};

// Helper function to parse M3U
function parseM3U(content) {
  const lines = content.split("\n");
  const channels = [];
  let currentChannel = {};

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].trim();
    
    if (line.startsWith("#EXTINF")) {
      currentChannel = {};
      
      // Extract metadata
      const metaMatch = line.match(/#EXTINF:-?[\d]+\s*(.*?),(.*)/);
      if (metaMatch) {
        const [, attributes, name] = metaMatch;
        currentChannel.name = name.trim();
        
        // Parse attributes
        const attrMatch = attributes.match(/tvg-id="([^"]*)"/);
        currentChannel.id = attrMatch ? attrMatch[1] : generateId(name);
        
        const logoMatch = attributes.match(/tvg-logo="([^"]*)"/);
        currentChannel.logo = logoMatch ? logoMatch[1] : null;
        
        const groupMatch = attributes.match(/group-title="([^"]*)"/);
        currentChannel.group = groupMatch ? groupMatch[1] : "General";
        
        const countryMatch = attributes.match(/tvg-country="([^"]*)"/);
        currentChannel.country = countryMatch ? countryMatch[1] : "International";
      }
    } else if (line.startsWith("http")) {
      currentChannel.url = line;
      if (currentChannel.name) {
        channels.push({...currentChannel});
      }
    }
  }
  
  return channels;
}

function generateId(name) {
  return name.toLowerCase()
    .replace(/[^a-z0-9]/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '');
}

// Fetch channels with caching
async function fetchChannels() {
  const now = Date.now();
  
  // Return cached data if still valid
  if (channelCache.data.length > 0 && now - channelCache.timestamp < CACHE_DURATION) {
    console.log('Returning cached channels');
    return channelCache.data;
  }
  
  try {
    console.log('Fetching fresh channel data...');
    const response = await fetch(IPTV_URL);
    
    if (!response.ok) {
      throw new Error(`HTTP ${response.status}`);
    }
    
    const text = await response.text();
    const channels = parseM3U(text);
    
    // Update cache
    channelCache = {
      data: channels,
      timestamp: now
    };
    
    console.log(`Fetched ${channels.length} channels`);
    return channels;
  } catch (error) {
    console.error('Error fetching channels:', error);
    
    // Return cached data even if stale if available
    if (channelCache.data.length > 0) {
      console.log('Returning stale cache due to error');
      return channelCache.data;
    }
    
    throw error;
  }
}

// API Routes
app.get("/api/channels", async (req, res) => {
  try {
    const { search, category } = req.query;
    let channels = await fetchChannels();
    
    // Apply filters
    if (search) {
      const searchLower = search.toLowerCase();
      channels = channels.filter(ch => 
        ch.name.toLowerCase().includes(searchLower) ||
        (ch.group && ch.group.toLowerCase().includes(searchLower))
      );
    }
    
    if (category && category !== 'all') {
      channels = channels.filter(ch => 
        ch.group && ch.group.toLowerCase().includes(category.toLowerCase())
      );
    }
    
    res.json(channels);
  } catch (err) {
    console.error('API Error:', err);
    res.status(500).json({ 
      error: "Failed to load IPTV list",
      message: err.message 
    });
  }
});

app.get("/api/channels/stats", async (req, res) => {
  try {
    const channels = await fetchChannels();
    const stats = {
      total: channels.length,
      groups: {},
      countries: {}
    };
    
    channels.forEach(ch => {
      // Count by group
      const group = ch.group || 'General';
      stats.groups[group] = (stats.groups[group] || 0) + 1;
      
      // Count by country
      const country = ch.country || 'International';
      stats.countries[country] = (stats.countries[country] || 0) + 1;
    });
    
    res.json(stats);
  } catch (err) {
    res.status(500).json({ error: "Failed to load statistics" });
  }
});

app.get("/api/health", (req, res) => {
  res.json({ 
    status: "ok", 
    timestamp: new Date().toISOString(),
    cacheAge: Date.now() - channelCache.timestamp
  });
});

const PORT = process.env.PORT || 3000;
app.listen(PORT, () => {
  console.log(`IPTV Server running on port ${PORT}`);
});