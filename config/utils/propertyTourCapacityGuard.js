const fs = require('node:fs');
const os = require('node:os');

function availableMemoryBytes() {
  try {
    const match = fs.readFileSync('/proc/meminfo', 'utf8').match(/^MemAvailable:\s+(\d+)\s+kB/m);
    if (match) return Number(match[1]) * 1024;
  } catch {}
  return os.freemem();
}
function availableDiskBytes() {
  try { const disk=fs.statfsSync(os.tmpdir());return Number(disk.bavail)*Number(disk.bsize); } catch { return 0; }
}
function canStartTour({ diskBytes = availableDiskBytes(), availableBytes = availableMemoryBytes(), load = os.loadavg()[0],
    cpuCount = os.cpus().length, minAvailableMB = 5120, maxLoadRatio = 0.8, reservedJobs = 0 } = {}) {
  return diskBytes >= (10 + reservedJobs * 2) * 1024 ** 3 && availableBytes >= (minAvailableMB + reservedJobs * 1536) * 1024 * 1024 &&
    Number(load) + reservedJobs * 2 <= Math.max(1, cpuCount) * maxLoadRatio;
}
module.exports = { canStartTour, availableMemoryBytes, availableDiskBytes };