/**
 * Page shell shared by admin pages and their skeletons. `w-full` matters: the root
 * layout is a flex column, so a `mx-auto` child without it shrinks to its content
 * width and then grows as data loads in.
 */
export const ADMIN_MAIN_CLASS =
  "mx-auto w-full min-w-0 max-w-4xl overflow-x-clip px-4 py-8 [scrollbar-gutter:stable]";
