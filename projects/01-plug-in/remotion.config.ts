// Remotion CLI configuration — applies to `remotion render`, `still` and `studio`.
import { Config } from "@remotion/cli/config";

Config.setVideoImageFormat("png"); // png frames → ffmpeg tags output yuv420p (jpeg gives yuvj420p)
Config.setCodec("h264");
Config.setPixelFormat("yuv420p");
Config.setCrf(18);
Config.setOverwriteOutput(true);

// Optional: point at a specific Chrome / headless-shell binary (e.g. when the project
// lives in a very deep Windows path and the bundled binary exceeds MAX_PATH).
if (process.env.REMOTION_BROWSER_EXECUTABLE) {
  Config.setBrowserExecutable(process.env.REMOTION_BROWSER_EXECUTABLE);
}
// Same idea for Remotion's compositor/ffmpeg binaries (copy of
// node_modules/@remotion/compositor-<platform>) — only needed for MAX_PATH issues.
if (process.env.REMOTION_BINARIES_DIRECTORY) {
  Config.setBinariesDirectory(process.env.REMOTION_BINARIES_DIRECTORY);
}
