import { ForgeUserAvatar } from "@/components/forge-user-avatar";
import { useActiveForgeGhHost } from "@/lib/git/host";
import type { ReviewThreadOut } from "@/lib/git/types";
import { cn } from "@/lib/utils";

type Participant = { author: string; avatarUrl: string };

export function reviewDiscussionParticipants(
  threads: readonly ReviewThreadOut[],
): Participant[] {
  const authors = new Map<string, Participant>();
  for (const thread of threads)
    for (const note of thread.comments) {
      const author = note.author.trim();
      if (!author) continue;
      const key = author.toLowerCase();
      const previous = authors.get(key);
      if (!previous || (!previous.avatarUrl && note.authorAvatarUrl))
        authors.set(key, { author, avatarUrl: note.authorAvatarUrl });
    }
  return [...authors.values()];
}

export function ReviewDiscussionAvatars({
  participants,
  className,
}: {
  participants: readonly Participant[];
  className?: string;
}) {
  const ghHost = useActiveForgeGhHost();
  const hidden = participants.length - 3;
  return (
    <span
      aria-hidden
      className={cn(
        "inline-flex shrink-0 items-center -space-x-1.5",
        className,
      )}
    >
      {participants.slice(0, 3).map(({ author, avatarUrl }) => (
        <ForgeUserAvatar
          key={author.toLowerCase()}
          login={author}
          avatarUrl={avatarUrl}
          ghHost={ghHost}
          className="size-4 border border-background [&_[data-slot=avatar-fallback]]:text-[8px]"
          decorative
        />
      ))}
      {hidden > 0 && (
        <span className="grid h-4 min-w-4 place-items-center rounded-full border border-background bg-muted px-0.5 text-[8px] leading-none text-foreground">
          +{hidden}
        </span>
      )}
    </span>
  );
}
