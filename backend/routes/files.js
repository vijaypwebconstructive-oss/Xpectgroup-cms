import express from "express";
import multer from "multer";
import Invitation from "../models/Invitation.js";
import {
  saveFile,
  findFile,
  openFileStream,
  isValidFileKey,
} from "../services/fileStore.js";

/**
 * File routes:
 *   POST /api/files/onboarding  → upload one onboarding document (needs a valid invite token)
 *   GET  /api/files/:key        → view / download a stored file
 */

const router = express.Router();

const ALLOWED_MIME_TYPES = [
  "application/pdf",
  "image/jpeg",
  "image/png",
  "image/webp",
];
export const MAX_FILE_SIZE = 10 * 1024 * 1024; // 10MB

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_FILE_SIZE },
  fileFilter: (req, file, cb) => {
    if (ALLOWED_MIME_TYPES.includes(file.mimetype)) return cb(null, true);
    cb(new Error("Only PDF, JPG, PNG or WEBP files are allowed."));
  },
});

// Invitations that can no longer be used to upload
const CLOSED_STATUSES = ["COMPLETED", "EXPIRED"];

router.post(
  "/onboarding",
  (req, res, next) => {
    upload.single("file")(req, res, (err) => {
      if (err) {
        const message =
          err.code === "LIMIT_FILE_SIZE"
            ? "File is too large. Maximum size is 10MB."
            : err.message || "Upload failed.";
        return res.status(400).json({ error: "Upload error", message });
      }
      next();
    });
  },
  async (req, res) => {
    try {
      if (!req.file) {
        return res.status(400).json({
          error: "Validation error",
          message: "Please choose a file to upload.",
        });
      }

      const inviteToken = String(req.body.inviteToken || "").trim();
      const invitation = inviteToken
        ? await Invitation.findOne({ inviteToken }).lean()
        : null;

      if (!invitation || CLOSED_STATUSES.includes(invitation.status)) {
        return res.status(403).json({
          error: "Not allowed",
          message: "This onboarding link is no longer valid.",
        });
      }

      const url = await saveFile(req.file.buffer, {
        fileName: req.file.originalname,
        contentType: req.file.mimetype,
        metadata: { source: "onboarding", invitationId: invitation.id },
      });

      res.status(201).json({ url });
    } catch (error) {
      console.error("Onboarding file upload error:", error);
      res.status(500).json({
        error: "Upload failed",
        message: error.message,
      });
    }
  },
);

router.get("/:key", async (req, res) => {
  try {
    if (!isValidFileKey(req.params.key)) {
      return res.status(404).json({ error: "Not found" });
    }

    const file = await findFile(req.params.key);
    if (!file) {
      return res.status(404).json({ error: "Not found" });
    }

    const fileName = String(file.metadata?.originalName || "file").replace(
      /["\r\n]/g,
      "",
    );

    res.set({
      "Content-Type": file.metadata?.contentType || "application/octet-stream",
      "Content-Length": file.length,
      "Content-Disposition": `inline; filename="${encodeURIComponent(fileName)}"`,
      "Cache-Control": "private, max-age=86400",
      "X-Content-Type-Options": "nosniff",
    });

    openFileStream(file._id)
      .on("error", () => {
        if (!res.headersSent) res.status(500).end();
        else res.destroy();
      })
      .pipe(res);
  } catch (error) {
    console.error("File download error:", error);
    res.status(500).json({ error: "Failed to load file" });
  }
});

export default router;
