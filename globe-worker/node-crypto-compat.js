import { Buffer } from "node:buffer";
import { createCipheriv as cipher, createDecipheriv as decipher } from "crypto";

export * from "crypto";

// The NetEase SDK uses Node's null IV convention for ECB. Workers' Node
// adapter needs the equivalent zero-length IV for those calls.
const emptyIv = Buffer.alloc(0);
const compatibleIv = (algorithm, iv) => iv === null && algorithm.endsWith("-ecb") ? emptyIv : iv;

export const createCipheriv = (algorithm, key, iv, options) =>
  cipher(algorithm, key, compatibleIv(algorithm, iv), options);

export const createDecipheriv = (algorithm, key, iv, options) =>
  decipher(algorithm, key, compatibleIv(algorithm, iv), options);
