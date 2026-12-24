import crypto from "crypto";
import { Readable } from "stream";
import mongoose from "mongoose";

/**
 * File storage in MongoDB GridFS.
 *
 * Large files (onboarding documents, signed contracts) are kept out of the
 * staff record, because a single MongoDB document cannot exceed 16 MB.
 * Each file gets a random, unguessable key; the record stores only its URL
 * ("/api/files/<key>"), which resolveFileUrl() on the frontend turns into a
 * full address.
 */

const BUCKET_NAME = "uploadedFiles";
export const FILES_URL = "/api/files";

const getBucket = () =>
  new mongoose.mongo.GridFSBucket(mongoose.connection.db, {
    bucketName: BUCKET_NAME,
  });

export const isValidFileKey = (key) => /^[a-f0-9]{32}$/.test(String(key));

/** Save a file buffer and return its URL path. */
export const saveFile = (buffer, { fileName, contentType, metadata = {} }) => {
  const key = crypto.randomBytes(16).toString("hex");

  return new Promise((resolve, reject) => {
    const uploadStream = getBucket().openUploadStream(key, {
      metadata: { ...metadata, originalName: fileName, contentType },
    });

    Readable.from(buffer)
      .pipe(uploadStream)
      .on("finish", () => resolve(`${FILES_URL}/${key}`))
      .on("error", reject);
  });
};

/** Find a stored file's info by its key, or null. */
export const findFile = async (key) => {
  const [file] = await getBucket()
    .find({ filename: key })
    .limit(1)
    .toArray();
  return file || null;
};

/** Stream a stored file's contents. */
export const openFileStream = (fileId) => getBucket().openDownloadStream(fileId);
