package com.lasergame.console;

import android.util.AtomicFile;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileNotFoundException;
import java.io.FileOutputStream;
import java.io.IOException;
import java.nio.file.Files;

/** App-private AtomicFile adapter. It requires no external-storage permission. */
final class AtomicHistoryStorage implements GameHistory.Storage {
  private final AtomicFile file;
  AtomicHistoryStorage(File directory) {
    file = new AtomicFile(new File(directory, "games.json"));
  }

  @Override
  public byte[] read() throws IOException {
    File base = file.getBaseFile();
    if (base.exists()
        && (!base.isFile() || Files.isSymbolicLink(base.toPath())
            || base.length() > GameHistory.MAX_BYTES))
      throw new IOException("History is not a bounded regular file");
    try (FileInputStream input = file.openRead();
        ByteArrayOutputStream output = new ByteArrayOutputStream()) {
      byte[] chunk = new byte[4096];
      int count;
      while ((count = input.read(chunk)) != -1) {
        if (output.size() + count > GameHistory.MAX_BYTES)
          throw new IOException("History exceeded 5 MiB");
        output.write(chunk, 0, count);
      }
      return output.toByteArray();
    } catch (FileNotFoundException absent) {
      return null;
    }
  }

  @Override
  public void write(byte[] bytes) throws IOException {
    if (bytes.length > GameHistory.MAX_BYTES)
      throw new IOException("History exceeded 5 MiB");
    FileOutputStream output = null;
    try {
      output = file.startWrite();
      output.write(bytes);
      file.finishWrite(output);
      output = null;
      // AtomicFile logs some platform rename failures instead of throwing; verify the committed
      // bytes.
      if (!java.util.Arrays.equals(bytes, read()))
        throw new IOException("History commit could not be verified");
    } catch (IOException | RuntimeException failure) {
      if (output != null)
        file.failWrite(output);
      throw new IOException("History could not be saved or verified", failure);
    }
  }
}
