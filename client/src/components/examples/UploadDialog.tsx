import { useState } from "react";
import UploadDialog from "../UploadDialog";
import { Button } from "@/components/ui/button";

export default function UploadDialogExample() {
  const [open, setOpen] = useState(false);

  return (
    <div className="p-4">
      <Button onClick={() => setOpen(true)} data-testid="button-open-dialog">
        Open Upload Dialog
      </Button>
      <UploadDialog
        open={open}
        onOpenChange={setOpen}
        onUpload={(file, title) => {
          console.log("Uploaded:", file.name, "as", title);
        }}
      />
    </div>
  );
}
