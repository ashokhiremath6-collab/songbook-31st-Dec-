import { ExternalLink, Music } from "lucide-react";
import { Button } from "@/components/ui/button";

export default function BackingTracks() {
  return (
    <section className="flex-1 overflow-auto p-6 md:p-10" aria-labelledby="backing-tracks-title">
      <div className="mx-auto max-w-xl space-y-6">
        <div>
          <Music className="mb-3 h-8 w-8 text-primary" aria-hidden="true" />
          <h1 id="backing-tracks-title" className="text-2xl font-bold">Backing Tracks</h1>
          <p className="mt-2 text-muted-foreground">Find a track on Jamtrackers and jam along.</p>
        </div>
        <div className="rounded-lg border bg-card p-5 space-y-4">
          <h2 className="text-lg font-semibold">Jamtrackers</h2>
          <p className="text-sm text-muted-foreground">
            Browse backing tracks or search by key, genre and tempo.
            Links open in a new browser tab; playback stays on Jamtrackers.
          </p>
          <div className="flex flex-col gap-3 sm:flex-row">
            <Button asChild>
              <a href="https://www.jamtrackers.com/jamtracks/recently-added" target="_blank" rel="noopener noreferrer" data-testid="link-browse-backing-tracks">
                Browse tracks <ExternalLink className="ml-2 h-4 w-4" aria-hidden="true" />
              </a>
            </Button>
            <Button asChild variant="outline">
              <a href="https://www.jamtrackers.com/jamtracks/advanced-search" target="_blank" rel="noopener noreferrer" data-testid="link-search-backing-tracks">
                Search tracks <ExternalLink className="ml-2 h-4 w-4" aria-hidden="true" />
              </a>
            </Button>
          </div>
        </div>
        <div className="rounded-lg border p-5 space-y-2">
          <h2 className="font-semibold">Play through your STAGEPAS 200</h2>
          <p className="text-sm text-muted-foreground">
            Pair your iPhone with the speaker in Bluetooth settings, then open a track and press Play.
            Keep your guitar connected by cable and start with low volume.
          </p>
        </div>
        <p className="text-sm text-muted-foreground">
          Songbook audio stops when you enter this section. Your uploaded tracks stay with your songs.
          Songbook’s pitch controls do not apply to Jamtrackers playback.
        </p>
      </div>
    </section>
  );
}
