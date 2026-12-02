package com.lasergame.console;

import android.util.AtomicFile;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileNotFoundException;
import java.io.FileOutputStream;
import java.io.IOException;
import java.nio.file.Files;
import java.util.Arrays;

/** Private bounded file; AtomicFile preserves the prior document on an interrupted write. */
final class AtomicPresetsStorage implements RulePresets.Storage {
  private final AtomicFile file;
  AtomicPresetsStorage(File directory) {
    file = new AtomicFile(new File(directory, "presets.json"));
  }
  public byte[] read() throws IOException {
    File base = file.getBaseFile();
    for (File candidate : new File[] {base, new File(base.getPath() + ".bak")})
      if (Files.isSymbolicLink(candidate.toPath())
          || candidate.exists()
              && (!candidate.isFile() || candidate.length() > RulePresets.MAX_BYTES))
        throw new IOException("Presets are not a bounded regular file");
    try (FileInputStream input = file.openRead();
        ByteArrayOutputStream output = new ByteArrayOutputStream()) {
      byte[] chunk = new byte[4096];
      int count;
      while ((count = input.read(chunk)) != -1) {
        if (output.size() + count > RulePresets.MAX_BYTES)
          throw new IOException("Presets exceed 128 KiB");
        output.write(chunk, 0, count);
      }
      return output.toByteArray();
    } catch (FileNotFoundException absent) {
      if (base.exists() || new File(base.getPath() + ".bak").exists())
        throw new IOException("Presets could not be read", absent);
      return null;
    }
  }
  public void write(byte[] bytes) throws IOException {
    if (bytes.length > RulePresets.MAX_BYTES)
      throw new IOException("Presets exceed 128 KiB");
    FileOutputStream output = null;
    try {
      output = file.startWrite();
      output.write(bytes);
      file.finishWrite(output);
      output = null;
      if (!Arrays.equals(bytes, read()))
        throw new IOException("Presets commit could not be verified");
    } catch (IOException | RuntimeException failure) {
      if (output != null)
        file.failWrite(output);
      throw new IOException("Presets could not be saved or verified", failure);
    }
  }
}
