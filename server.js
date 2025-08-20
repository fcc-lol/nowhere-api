import express from "express";
import multer from "multer";
import cors from "cors";
import path from "path";
import fs from "fs";
import { v4 as uuidv4 } from "uuid";
import { fileURLToPath } from "url";
import { dirname } from "path";

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

const app = express();
const PORT = 3112;

// Create uploads directory if it doesn't exist
const uploadsDir = path.join(__dirname, "uploads");
if (!fs.existsSync(uploadsDir)) {
  fs.mkdirSync(uploadsDir, { recursive: true });
}

// Create descriptions file path
const descriptionsFile = path.join(uploadsDir, "descriptions.json");

// Function to load descriptions from JSON file
const loadDescriptions = () => {
  try {
    if (fs.existsSync(descriptionsFile)) {
      const data = fs.readFileSync(descriptionsFile, "utf8");
      return JSON.parse(data);
    }
  } catch (error) {
    console.error("Error loading descriptions:", error);
  }
  return {};
};

// Function to save descriptions to JSON file
const saveDescriptions = (descriptions) => {
  try {
    fs.writeFileSync(descriptionsFile, JSON.stringify(descriptions, null, 2));
  } catch (error) {
    console.error("Error saving descriptions:", error);
  }
};

// Load existing descriptions
let descriptions = loadDescriptions();

// Helper function to format file size
const formatFileSize = (bytes) => {
  if (bytes === 0) return "0 Bytes";
  const k = 1024;
  const sizes = ["Bytes", "KB", "MB", "GB"];
  const i = Math.floor(Math.log(bytes) / Math.log(k));
  return parseFloat((bytes / Math.pow(k, i)).toFixed(2)) + " " + sizes[i];
};

// CORS configuration - Allow requests from your iOS app
app.use(
  cors({
    origin: "*", // In production, specify your app's domain
    methods: ["GET", "POST"],
    allowedHeaders: ["Content-Type", "Authorization"]
  })
);

// Body parser middleware
app.use(express.json());
app.use(express.urlencoded({ extended: true }));

// Configure multer for file uploads
const storage = multer.diskStorage({
  destination: function (req, file, cb) {
    cb(null, uploadsDir);
  },
  filename: function (req, file, cb) {
    // Generate unique filename with timestamp and UUID
    const uniqueSuffix = Date.now() + "-" + uuidv4();
    const ext = path.extname(file.originalname) || ".jpg";
    cb(null, "photo-" + uniqueSuffix + ext);
  }
});

// File filter to accept only images
const fileFilter = (req, file, cb) => {
  if (file.mimetype.startsWith("image/")) {
    cb(null, true);
  } else {
    cb(new Error("Only image files are allowed"), false);
  }
};

const upload = multer({
  storage: storage,
  fileFilter: fileFilter,
  limits: {
    fileSize: 10 * 1024 * 1024, // 10MB limit
    files: 1 // Only allow 1 file per request
  }
});

// Health check endpoint
app.get("/", (req, res) => {
  res.json({
    status: "success",
    message: "Photo upload server is running",
    timestamp: new Date().toISOString()
  });
});

// Photo upload endpoint - matches your iOS app's POST request
app.post("/upload", upload.single("image"), (req, res) => {
  try {
    // Check if file was uploaded
    if (!req.file) {
      return res.status(400).json({
        status: "error",
        message: "No image file uploaded"
      });
    }

    // Get additional form data (description from iOS app)
    const description = req.body.description || "No description provided";

    // File information
    const fileInfo = {
      id: uuidv4(),
      originalName: req.file.originalname,
      filename: req.file.filename,
      path: req.file.path,
      size: req.file.size,
      mimetype: req.file.mimetype,
      description: description,
      uploadedAt: new Date().toISOString()
    };

    // Log the upload
    console.log("Photo uploaded:", fileInfo);

    // Save description to JSON file
    descriptions[fileInfo.id] = description;
    saveDescriptions(descriptions);

    // You can save file info to database here
    // await saveFileInfoToDatabase(fileInfo);

    // Send success response
    res.status(200).json({
      status: "success",
      message: "Photo uploaded successfully",
      data: {
        id: fileInfo.id,
        filename: fileInfo.filename,
        size: fileInfo.size,
        uploadedAt: fileInfo.uploadedAt
      }
    });
  } catch (error) {
    console.error("Upload error:", error);
    res.status(500).json({
      status: "error",
      message: "Failed to upload photo",
      error: error.message
    });
  }
});

// Endpoint to serve uploaded images
app.get("/uploads/:filename", (req, res) => {
  const filename = req.params.filename;
  const filePath = path.join(uploadsDir, filename);

  // Check if file exists
  if (fs.existsSync(filePath)) {
    res.sendFile(filePath);
  } else {
    res.status(404).json({
      status: "error",
      message: "File not found"
    });
  }
});

// Endpoint to get photo info including description
app.get("/photo/:filename", (req, res) => {
  const filename = req.params.filename;
  const filePath = path.join(uploadsDir, filename);

  if (!fs.existsSync(filePath)) {
    return res.status(404).json({
      status: "error",
      message: "File not found"
    });
  }

  const stats = fs.statSync(filePath);

  // Extract UUID to find description
  const filenameMatch = filename.match(/photo-\d+-([a-f0-9-]+)\./);
  let description = "No description";

  if (filenameMatch) {
    const fileUuid = filenameMatch[1];
    for (const [id, desc] of Object.entries(descriptions)) {
      if (id.includes(fileUuid)) {
        description = desc;
        break;
      }
    }
  }

  res.json({
    status: "success",
    data: {
      filename: filename,
      size: stats.size,
      uploadedAt: stats.birthtime,
      url: `/uploads/${filename}`,
      description: description
    }
  });
});

// Get list of uploaded files
app.get("/uploads", (req, res) => {
  try {
    const files = fs
      .readdirSync(uploadsDir)
      .filter((file) => file.startsWith("photo-"))
      .map((file) => {
        const filePath = path.join(uploadsDir, file);
        const stats = fs.statSync(filePath);

        // Extract the UUID from filename to find matching description
        const filenameMatch = file.match(/photo-\d+-([a-f0-9-]+)\./);
        let description = "No description";

        if (filenameMatch) {
          const fileUuid = filenameMatch[1];
          // Find description by matching UUID pattern in the descriptions
          // This is a simple lookup - in production you'd want a proper database
          for (const [id, desc] of Object.entries(descriptions)) {
            if (id.includes(fileUuid) || (desc && typeof desc === "string")) {
              description = desc;
              break;
            }
          }
        }

        return {
          filename: file,
          size: stats.size,
          uploadedAt: stats.birthtime,
          url: `/uploads/${file}`,
          description: description
        };
      })
      .sort((a, b) => new Date(b.uploadedAt) - new Date(a.uploadedAt));

    res.json({
      status: "success",
      count: files.length,
      files: files
    });
  } catch (error) {
    res.status(500).json({
      status: "error",
      message: "Failed to get file list",
      error: error.message
    });
  }
});

// Get all photos with additional metadata
app.get("/photos", (req, res) => {
  try {
    const { limit, offset, search } = req.query;

    let files = fs
      .readdirSync(uploadsDir)
      .filter((file) => file.startsWith("photo-"))
      .map((file) => {
        const filePath = path.join(uploadsDir, file);
        const stats = fs.statSync(filePath);

        // Extract the UUID from filename to find matching description
        const filenameMatch = file.match(/photo-\d+-([a-f0-9-]+)\./);
        let description = "No description";

        if (filenameMatch) {
          const fileUuid = filenameMatch[1];
          for (const [id, desc] of Object.entries(descriptions)) {
            if (id.includes(fileUuid) || (desc && typeof desc === "string")) {
              description = desc;
              break;
            }
          }
        }

        return {
          filename: file,
          size: stats.size,
          sizeFormatted: formatFileSize(stats.size),
          uploadedAt: stats.birthtime,
          url: `/uploads/${file}`,
          infoUrl: `/photo/${file}`,
          description: description
        };
      })
      .sort((a, b) => new Date(b.uploadedAt) - new Date(a.uploadedAt));

    // Apply search filter if provided
    if (search) {
      files = files.filter(
        (file) =>
          file.description.toLowerCase().includes(search.toLowerCase()) ||
          file.filename.toLowerCase().includes(search.toLowerCase())
      );
    }

    // Apply pagination
    const totalCount = files.length;
    const offsetNum = parseInt(offset) || 0;
    const limitNum = parseInt(limit) || totalCount;

    files = files.slice(offsetNum, offsetNum + limitNum);

    res.json({
      status: "success",
      count: files.length,
      total: totalCount,
      offset: offsetNum,
      limit: limitNum,
      photos: files
    });
  } catch (error) {
    res.status(500).json({
      status: "error",
      message: "Failed to get photos list",
      error: error.message
    });
  }
});

// Error handling middleware
app.use((error, req, res, next) => {
  if (error instanceof multer.MulterError) {
    if (error.code === "LIMIT_FILE_SIZE") {
      return res.status(400).json({
        status: "error",
        message: "File too large. Maximum size is 10MB"
      });
    }
    if (error.code === "LIMIT_FILE_COUNT") {
      return res.status(400).json({
        status: "error",
        message: "Too many files. Only 1 file allowed"
      });
    }
  }

  res.status(500).json({
    status: "error",
    message: error.message || "Internal server error"
  });
});

// 404 handler
app.use((req, res) => {
  res.status(404).json({
    status: "error",
    message: "Endpoint not found"
  });
});

app.listen(PORT, () => {
  console.log(`🚀 Photo upload server running on port ${PORT}`);
  console.log(`📁 Uploads directory: ${uploadsDir}`);
  console.log(`🌐 Server URL: http://localhost:${PORT}`);
});
