// Dropped photos and folders, shared by both pages.
const isImage = f => f.type.startsWith('image/') || /\.(jpe?g|png|webp|gif|bmp|avif|heic|heif)$/i.test(f.name);

// Resolves to the image files in a drop. Folders are read all the way down.
function droppedImages(transfer) {
  // The browser empties the drop after this event, so take every entry before waiting on anything.
  const entries = [...transfer.items].filter(i => i.kind === 'file').map(i => i.webkitGetAsEntry?.() || i.getAsFile());
  const read = async entry => {
    if (!entry) return [];
    if (entry instanceof File) return [entry];
    if (entry.isFile) return [await new Promise((yes, no) => entry.file(yes, no))];
    const reader = entry.createReader(), found = [];
    for (;;) {                     // readEntries hands over at most 100 at a time
      const part = await new Promise((yes, no) => reader.readEntries(yes, no));
      if (!part.length) break;
      found.push(...part);
    }
    found.sort((a, b) => a.name.localeCompare(b.name, 'en', { numeric: true }));
    return (await Promise.all(found.map(read))).flat();
  };
  return Promise.all(entries.map(read)).then(all => all.flat().filter(isImage));
}
