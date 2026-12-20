import express from "express";
import Item from "../models/Item.js";
import multer from "multer";
import sharp from "sharp";
import cloudinary from "../utils/cloudinary.js";
import streamifier from "streamifier";
import { protect, adminProtect } from "../middleware/auth.js";
import { sanitiseOptionalText } from "../utils/orderFields.js";

const CATEGORY_MAX_LENGTH = 60;
const UNIT_MAX_LENGTH = 20;
const NAME_MAX_LENGTH = 200;
const DESCRIPTION_MAX_LENGTH = 5000;

const storage = multer.memoryStorage();
const upload = multer({
  storage,
  limits: { fileSize: 5 * 1024 * 1024, files: 1 },
  fileFilter: (req, file, cb) => {
    if (!file.mimetype.startsWith("image/")) {
      return cb(new Error("Only image uploads are allowed"));
    }
    cb(null, true);
  },
});
const router = express.Router();

const uploadImage = (req, res, next) => {
  upload.single("image")(req, res, (err) => {
    if (err) {
      return res.status(400).json({ message: err.message });
    }
    next();
  });
};

router.post("/", protect, adminProtect, uploadImage, async (req, res) => {
  try {
    const { name, price, stock, description, category, unit } = req.body;

    // Checked against undefined/null/"" rather than for falsiness, so a price
    // or stock of 0 is accepted. A free item, and an item added before it is
    // in stock, are both legitimate.
    const isMissing = (value) =>
      value === undefined || value === null || value === "";

    if (typeof name !== "string" || !name.trim()) {
      return res.status(400).json({ message: "Please provide an item name" });
    }

    if (name.trim().length > NAME_MAX_LENGTH) {
      return res.status(400).json({ message: "Item name is too long" });
    }

    if (isMissing(price) || isMissing(stock)) {
      return res.status(400).json({ message: "Missing required fields" });
    }

    // Validated the same way as PATCH, which already rejected these. Without
    // it a non-numeric price reached mongoose as NaN and surfaced as a 500.
    const parsedPrice = Number(price);
    if (!Number.isFinite(parsedPrice) || parsedPrice < 0) {
      return res.status(400).json({ message: "Price must be a positive number" });
    }

    const parsedStock = Number(stock);
    if (!Number.isInteger(parsedStock) || parsedStock < 0) {
      return res.status(400).json({ message: "Stock must be a whole number" });
    }

    const parsedDescription = sanitiseOptionalText(
      description,
      "description",
      DESCRIPTION_MAX_LENGTH
    );
    if (!parsedDescription.ok) {
      return res.status(400).json({ message: parsedDescription.message });
    }

    const parsedCategory = sanitiseOptionalText(category, "category", CATEGORY_MAX_LENGTH);
    if (!parsedCategory.ok) {
      return res.status(400).json({ message: parsedCategory.message });
    }

    const parsedUnit = sanitiseOptionalText(unit, "unit", UNIT_MAX_LENGTH);
    if (!parsedUnit.ok) {
      return res.status(400).json({ message: parsedUnit.message });
    }

    let imageUrl = "";

    if (req.file) {
      const buffer = await sharp(req.file.buffer)
        .resize(800)
        .jpeg({ quality: 80 })
        .toBuffer();

      const uploadFromBuffer = (buffer) => {
        return new Promise((resolve, reject) => {
          const stream = cloudinary.uploader.upload_stream(
            { folder: "serenity-items" },
            (error, result) => {
              if (error) {
                console.error("Cloudinary upload error:", error);
                return reject(error);
              }
              resolve(result);
            }
          );
          streamifier.createReadStream(buffer).pipe(stream);
        });
      };

      const result = await uploadFromBuffer(buffer);
      imageUrl = result.secure_url || "https://res.cloudinary.com/drj7t97rd/image/upload/v1748499034/placeholder-images-image_large_pnwitd.webp";
    }

    const item = new Item({
      name: name.trim(),
      price: parsedPrice,
      stock: parsedStock,
      description: parsedDescription.value,
      category: parsedCategory.value,
      // Left undefined so the schema default applies.
      unit: parsedUnit.value || undefined,
      image: imageUrl,
      finalized: false,
    });

    await item.save();
    res.status(201).json(item);
  } catch (err) {
    console.error("Add item failed:", err);
    res.status(500).json({ message: "Failed to upload item" });
  }
});

router.patch('/finalize/:id', protect, adminProtect, async (req, res) => {
  try {
    // A malformed id is a missing item, not a server fault, and the read route
    // already treats it that way.
    const item = await Item.findByIdAndUpdate(
      req.params.id,
      { finalized: true },
      { returnDocument: "after" }
    ).catch(() => null);
    if (!item) return res.status(404).json({ message: "Item not found" });
    res.json(item);
  } catch (err) {
    console.error("Failed to finalize item:", err);
    res.status(500).json({ message: "Failed to finalize item" });
  }
});

router.get("/all", protect, adminProtect, async (req, res) => {
  try {
    const items = await Item.find();
    res.json(items);
  } catch (err) {
    console.error("Error fetching items:", err);
    res.status(500).json({ message: "Error fetching items" });
  }
});

router.get("/", async (req, res) => {
  try {
    const filter = { finalized: true };

    // Only a plain string is accepted, so ?category[$ne]= cannot inject an operator.
    if (typeof req.query.category === "string" && req.query.category.trim()) {
      filter.category = req.query.category.trim();
    }

    const items = await Item.find(filter);
    res.json(items);
  } catch (err) {
    console.error("Error fetching finalized items:", err);
    res.status(500).json({ message: "Error fetching finalized items" });
  }
});

// Registered after "/all" so that path is not swallowed by ":id".
router.get("/:id", async (req, res) => {
  try {
    const item = await Item.findById(req.params.id).catch(() => null);

    if (!item || !item.finalized) {
      return res.status(404).json({ message: "Item not found" });
    }

    res.json(item);
  } catch (err) {
    console.error("Error fetching item:", err);
    res.status(500).json({ message: "Error fetching item" });
  }
});

router.patch("/:id", protect, adminProtect, async (req, res) => {
  try {
    const { stock, price, category, unit } = req.body;
    const updateData = {};

    if (stock !== undefined) {
      const parsedStock = Number(stock);
      if (!Number.isInteger(parsedStock) || parsedStock < 0) {
        return res.status(400).json({ message: "Stock must be a whole number" });
      }
      updateData.stock = parsedStock;
    }

    if (price !== undefined) {
      const parsedPrice = Number(price);
      if (!Number.isFinite(parsedPrice) || parsedPrice < 0) {
        return res.status(400).json({ message: "Price must be a positive number" });
      }
      updateData.price = parsedPrice;
    }

    if (category !== undefined) {
      const parsedCategory = sanitiseOptionalText(category, "category", CATEGORY_MAX_LENGTH);
      if (!parsedCategory.ok) {
        return res.status(400).json({ message: parsedCategory.message });
      }
      updateData.category = parsedCategory.value === undefined ? "" : parsedCategory.value;
    }

    if (unit !== undefined) {
      const parsedUnit = sanitiseOptionalText(unit, "unit", UNIT_MAX_LENGTH);
      if (!parsedUnit.ok) {
        return res.status(400).json({ message: parsedUnit.message });
      }
      updateData.unit = parsedUnit.value || "pc";
    }

    if (Object.keys(updateData).length === 0) {
      return res.status(400).json({ message: "Nothing to update" });
    }

    const updatedItem = await Item.findByIdAndUpdate(
      req.params.id,
      updateData,
      { returnDocument: "after", runValidators: true }
    );

    if (!updatedItem) return res.status(404).json({ message: "Item not found" });

    res.json(updatedItem);
  } catch (err) {
    console.error("Failed to update item:", err);
    res.status(400).json({ message: "Failed to update item" });
  }
});

router.delete("/:id", protect, adminProtect, async (req, res) => {
  try {
    const deletedItem = await Item.findByIdAndDelete(req.params.id);
    if (!deletedItem) return res.status(404).json({ message: "Item not found" });
    res.json({ message: "Item deleted" });
  } catch (err) {
    console.error("Failed to delete item:", err);
    res.status(400).json({ message: "Failed to delete item" });
  }
});

export default router;
