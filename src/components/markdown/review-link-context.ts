import { createContext } from "react";

/** Only a remote review supplies this route. Other markdown surfaces keep
 * their repository-navigation and browser behaviors. */
export type FollowReviewMrLink = (
  target: number | string,
  mounted: () => boolean,
) => boolean;
export const ReviewMrLinkContext = createContext<FollowReviewMrLink | null>(
  null,
);
