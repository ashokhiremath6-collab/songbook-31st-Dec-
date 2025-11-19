import { useState } from "react";
import SearchBar from "../SearchBar";

export default function SearchBarExample() {
  const [value, setValue] = useState("");

  return (
    <div className="w-96 p-4">
      <SearchBar value={value} onChange={setValue} />
      {value && (
        <p className="mt-2 text-sm text-muted-foreground">
          Searching for: {value}
        </p>
      )}
    </div>
  );
}
