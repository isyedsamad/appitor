export async function compressReceiptImage(file, maxWidth = 1200, quality = 0.75) {
  if (!file || !file.type?.startsWith("image/")) {
    throw new Error("Please select a valid image file (JPG, PNG, WEBP).");
  }

  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error("Failed to read image file."));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error("Failed to decode image."));
      img.onload = () => {
        const scale = img.width > maxWidth ? maxWidth / img.width : 1;
        const width = Math.round(img.width * scale);
        const height = Math.round(img.height * scale);

        const canvas = document.createElement("canvas");
        canvas.width = width;
        canvas.height = height;

        const ctx = canvas.getContext("2d");
        if (!ctx) {
          reject(new Error("Canvas context unavailable."));
          return;
        }
        ctx.fillStyle = "#ffffff";
        ctx.fillRect(0, 0, width, height);
        ctx.drawImage(img, 0, 0, width, height);

        const dataUrl = canvas.toDataURL("image/jpeg", quality);
        const base64 = dataUrl.split(",")[1];
        const sizeKB = Math.round((base64.length * 3) / 4 / 1024);

        resolve({
          base64,
          mimeType: "image/jpeg",
          previewUrl: dataUrl,
          sizeKB,
        });
      };
      img.src = reader.result;
    };
    reader.readAsDataURL(file);
  });
}
