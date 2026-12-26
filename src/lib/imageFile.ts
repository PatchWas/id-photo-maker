/** A picture, by its type or, when the browser doesn't know the type (HEIC), by its name. */
export function isImageFile(file: File) {
  return file.type.startsWith('image/') || /\.(jpe?g|png|webp|heic|heif)$/i.test(file.name);
}
