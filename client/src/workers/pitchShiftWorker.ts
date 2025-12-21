import { SoundTouch } from "soundtouch-ts";

interface ProcessMessage {
  type: "process";
  interleaved: Float32Array;
  sampleRate: number;
  channels: number;
  semitones: number;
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
  const { type, interleaved, sampleRate, channels, semitones } = event.data;

  if (type !== "process") return;

  try {
    if (semitones === 0) {
      const response: CompleteMessage = { type: "complete", processed: interleaved };
      (self as unknown as Worker).postMessage(response, [interleaved.buffer]);
      return;
    }

    const st = new SoundTouch(sampleRate);
    
    // Apply correction (-0.12 semitones / ~12 cents) to compensate for SoundTouch sharpness
    const correctedSemitones = semitones - 0.12;
    const pitchRatio = Math.pow(2, correctedSemitones / 12);
    
    // Set all parameters explicitly for accurate pitch shifting
    st.pitch = pitchRatio;
    st.tempo = 1.0;  // Keep tempo unchanged
    st.rate = 1.0;   // Keep playback rate unchanged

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

    // Apply gain compensation - SoundTouch tends to reduce volume during pitch shifting
    // Boost by ~80% to restore original perceived volume (with soft limiting to prevent clipping)
    const gainBoost = 1.8;
    for (let i = 0; i < finalBuffer.length; i++) {
      let sample = finalBuffer[i] * gainBoost;
      // Soft limiter to prevent harsh clipping
      if (sample > 0.95) sample = 0.95 + (sample - 0.95) * 0.1;
      else if (sample < -0.95) sample = -0.95 + (sample + 0.95) * 0.1;
      finalBuffer[i] = Math.max(-1, Math.min(1, sample));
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
