import React from "react";

/** Shown for a moment while the code of a page is being downloaded. */
export const PageLoader: React.FC = () => (
  <div className="flex items-center justify-center w-full min-h-[40vh]" role="status" aria-live="polite">
    <div className="h-8 w-8 rounded-full border-2 border-gray-200 border-t-[#84cc16] animate-spin" />
  </div>
);

export default PageLoader;
