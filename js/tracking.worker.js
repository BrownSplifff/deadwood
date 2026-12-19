import { FilesetResolver, HandLandmarker } from "../lib/vision_bundle.js";
let tracker;
self.onmessage = async ({ data }) => {
  try {
    if (!data.frame) {
      tracker = await HandLandmarker.createFromOptions(
        await FilesetResolver.forVisionTasks(
          new URL("../lib", import.meta.url).href,
          true,
        ),
        {
          baseOptions: { modelAssetPath: new URL("../lib/hand.task", import.meta.url).href },
          runningMode: "VIDEO",
          numHands: 1,
        },
      );
      postMessage({ ready: true });
    } else
      postMessage({
        hands: tracker.detectForVideo(data.frame, data.time).landmarks,
      });
  } catch (err) {
    postMessage({ error: err.message });
  } finally {
    data.frame?.close();
  }
};
