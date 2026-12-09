import React from "react";

export interface PageHeroBannerProps {
  /** Photo shown as the banner background. */
  image: string;
  /** CSS object-position for the photo (e.g. "center 40%"). */
  imagePosition?: string;
  /** Tailwind max-width class of the inner container, so the title lines up with the page content below. */
  maxWidthClass?: string;
  className?: string;
  /** Page title / breadcrumb / intro. */
  children: React.ReactNode;
}

/**
 * Banner used at the top of the customer pages.
 *
 * The photo lives ONLY inside this banner (limited height, grows with the title text) and the page
 * content starts underneath it on a plain solid background, so content boxes never sit on top of the
 * photo. A white scrim behind the text keeps the title readable on any photo.
 */
export const PageHeroBanner: React.FC<PageHeroBannerProps> = ({
  image,
  imagePosition = "center",
  maxWidthClass = "max-w-[1300px]",
  className = "",
  children,
}) => (
  <section className={`relative w-full overflow-hidden bg-[#EEF1F4] border-b border-gray-200 ${className}`}>
    <img
      src={image}
      alt=""
      aria-hidden="true"
      style={{ objectPosition: imagePosition }}
      className="absolute inset-0 w-full h-full object-cover select-none pointer-events-none"
    />
    {/* Readability scrim behind the title only; the right side of the photo stays uncovered */}
    <div className="absolute inset-y-0 left-0 w-full md:w-3/4 max-w-4xl bg-gradient-to-r from-white/95 via-white/85 to-white/30 md:via-white/75 md:to-transparent pointer-events-none" />
    <div
      className={`relative z-10 ${maxWidthClass} w-full mx-auto px-4 sm:px-8 py-7 sm:py-10 lg:py-12 min-h-[210px] sm:min-h-[280px] lg:min-h-[320px] flex flex-col justify-center`}
    >
      {children}
    </div>
  </section>
);

export default PageHeroBanner;
