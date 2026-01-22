import { SoundTouch } from "soundtouch-ts";

interface ProcessMessage {
  type: "process";
  interleaved: Float32Array;
  sampleRate: number;
  channels: number;
  semitones: number;
  tempo?: number;
}

interface ProgressMessage {
  type: "progress";
  percent: number;
}

interface CompleteMessage {
  type: "complete";
  processed: Float32Array;
}

interface ErrorMessage {
  type: "error";
  message: string;
}

type WorkerMessage = ProgressMessage | CompleteMessage | ErrorMessage;

self.onmessage = (event: MessageEvent<ProcessMessage>) => {
  const { type, interleaved, sampleRate, channels, semitones, tempo = 1.0 } = event.data;

  if (type !== "process") return;

  try {
    // If no changes needed, return original
    if (semitones === 0 && tempo === 1.0) {
      const response: CompleteMessage = { type: "complete", processed: interleaved };
      (self as unknown as Worker).postMessage(response, [interleaved.buffer]);
      return;
    }

    const st = new SoundTouch(sampleRate);
    
    // Apply correction (-0.12 semitones / ~12 cents) to compensate for SoundTouch sharpness
    const correctedSemitones = semitones - 0.12;
    const pitchRatio = Math.pow(2, correctedSemitones / 12);
    
    // Set all parameters explicitly for accurate pitch shifting and tempo change
    st.pitch = pitchRatio;
    st.tempo = tempo;  // Apply tempo change (time stretch without pitch change)
    st.rate = 1.0;     // Keep playback rate unchanged

    const inputChunkSize = 8192;
    const totalSamples = interleaved.length;
    let inputOffset = 0;

    const outputChunks: Float32Array[] = [];
    const chunkSize = 4096;

    while (inputOffset < totalSamples) {
      const remaining = totalSamples - inputOffset;
      const chunkLength = Math.min(inputChunkSize, remaining);
      const chunk = interleaved.subarray(inputOffset, inputOffset + chunkLength);

      st.inputBuffer.putSamples(chunk);
      inputOffset += chunkLength;

      st.process();

      while (st.outputBuffer.frameCount > 0) {
        const available = st.outputBuffer.frameCount;
        const toReceive = Math.min(available, chunkSize);
        const outputChunk = new Float32Array(toReceive * channels);
        st.outputBuffer.receiveSamples(outputChunk, toReceive);
        outputChunks.push(outputChunk);
      }

      const progress: ProgressMessage = {
        type: "progress",
        percent: Math.round((inputOffset / totalSamples) * 100),
      };
      self.postMessage(progress);
    }

    st.process();

    while (st.outputBuffer.frameCount > 0) {
      const available = st.outputBuffer.frameCount;
      const toReceive = Math.min(available, chunkSize);
      const outputChunk = new Float32Array(toReceive * channels);
      st.outputBuffer.receiveSamples(outputChunk, toReceive);
      outputChunks.push(outputChunk);
    }

    const totalLength = outputChunks.reduce((acc, chunk) => acc + chunk.length, 0);
    const finalBuffer = new Float32Array(totalLength);
    let offset = 0;
    for (const chunk of outputChunks) {
      finalBuffer.set(chunk, offset);
      offset += chunk.length;
    }

    // Apply peak normalization - find the peak and normalize to 0.9 to preserve headroom
    // This prevents distortion while maintaining consistent volume levels
    let peak = 0;
    for (let i = 0; i < finalBuffer.length; i++) {
      const abs = Math.abs(finalBuffer[i]);
      if (abs > peak) peak = abs;
    }
    
    // Only normalize if peak is too low (below 0.5) or too high (above 0.95)
    // Target level is 0.9 to leave headroom for the external gain control
    const targetPeak = 0.9;
    if (peak > 0.001) { // Avoid division by near-zero
      let normalizationGain = 1.0;
      if (peak < 0.5) {
        // Audio is too quiet after pitch shift, boost it
        normalizationGain = Math.min(targetPeak / peak, 2.0); // Cap boost at 2x
      } else if (peak > 0.95) {
        // Audio is too hot, reduce to prevent clipping
        normalizationGain = targetPeak / peak;
      }
      
      if (normalizationGain !== 1.0) {
        for (let i = 0; i < finalBuffer.length; i++) {
          finalBuffer[i] = finalBuffer[i] * normalizationGain;
        }
      }
    }

    const response: CompleteMessage = { type: "complete", processed: finalBuffer };
    (self as unknown as Worker).postMessage(response, [finalBuffer.buffer]);
  } catch (error) {
    const errorMsg: ErrorMessage = {
      type: "error",
      message: error instanceof Error ? error.message : "Unknown error",
    };
    self.postMessage(errorMsg);
  }
};
