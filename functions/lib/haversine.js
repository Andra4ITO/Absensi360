/**
 * Algoritma Haversine untuk menghitung jarak lingkaran besar antara dua koordinat GPS dalam satuan meter.
 *
 * @param {number} lat1 Latitude titik 1 (derajat desimal)
 * @param {number} lon1 Longitude titik 1 (derajat desimal)
 * @param {number} lat2 Latitude titik 2 (derajat desimal)
 * @param {number} lon2 Longitude titik 2 (derajat desimal)
 * @returns {number} Jarak dalam meter
 */
function calculateDistance(lat1, lon1, lat2, lon2) {
  if (
    typeof lat1 !== "number" ||
    typeof lon1 !== "number" ||
    typeof lat2 !== "number" ||
    typeof lon2 !== "number"
  ) {
    throw new Error("Semua parameter koordinat GPS harus bertipe number.");
  }

  const R = 6371000; // Radius rata-rata bumi dalam meter
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLon = ((lon2 - lon1) * Math.PI) / 180;

  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos((lat1 * Math.PI) / 180) *
      Math.cos((lat2 * Math.PI) / 180) *
      Math.sin(dLon / 2) *
      Math.sin(dLon / 2);

  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return R * c; // Hasil dalam meter
}

module.exports = { calculateDistance };
