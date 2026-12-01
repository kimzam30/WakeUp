// Text recognition on the phone (v4 Phase 8d, timetable from a screenshot): Google ML Kit's Latin model, bundled in
// the app, so it works offline and nothing leaves the phone. Android only; null when the native part isn't built in.
import { requireOptionalNativeModule } from 'expo-modules-core';

export type OcrWord = { text: string; x: number; y: number; w: number; h: number };
type Ocr = {
  recognize(uri: string): Promise<OcrWord[]>; // every word in the picture, with its box in pixels
};
export default requireOptionalNativeModule<Ocr>('WakeupOcr');
