/** A replay's clock: seconds to two places, or minutes and seconds. */
export const formatClock = (ms: number, unit: "s" | "min"): string => {
  if (unit === "min") {
    const totalSeconds = Math.round(ms / 1000);
    const minutes = Math.floor(totalSeconds / 60);
    const seconds = totalSeconds % 60;

    return `${minutes}:${String(seconds).padStart(2, "0")}`;
  }

  return `${(ms / 1000).toFixed(2)} s`;
};
