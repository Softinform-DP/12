package com.graincheck.app;

import android.content.Intent;
import android.net.Uri;
import androidx.core.content.FileProvider;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.File;

@CapacitorPlugin(name = "SimpleShare")
public class SimpleSharePlugin extends Plugin {

    @PluginMethod
    public void shareFile(PluginCall call) {
        String path = call.getString("path", "");
        String mimeType = call.getString("mimeType", "application/pdf");

        if (path.isEmpty()) {
            call.reject("No path provided");
            return;
        }

        try {
            File file = new File(path);
            if (!file.exists()) {
                call.reject("File not found: " + path);
                return;
            }

            Uri uri = FileProvider.getUriForFile(
                getContext(),
                getContext().getPackageName() + ".fileprovider",
                file
            );

            Intent intent = new Intent(Intent.ACTION_SEND);
            intent.setType(mimeType);
            intent.putExtra(Intent.EXTRA_STREAM, uri);
            intent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);

            // Fire and forget — no startActivityForResult
            getActivity().startActivity(Intent.createChooser(intent, "GrainCheck"));
            call.resolve();
        } catch (Exception e) {
            call.reject("Share failed: " + e.getMessage());
        }
    }

    @PluginMethod
    public void shareText(PluginCall call) {
        String text = call.getString("text", "");

        if (text.isEmpty()) {
            call.reject("No text provided");
            return;
        }

        Intent intent = new Intent(Intent.ACTION_SEND);
        intent.setType("text/plain");
        intent.putExtra(Intent.EXTRA_TEXT, text);

        getActivity().startActivity(Intent.createChooser(intent, "GrainCheck"));
        call.resolve();
    }
}
