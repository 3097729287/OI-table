import type { SidebarSection } from "../../workspace/sidebarMenu";
import { ArchiveRows, LibraryArchiveRows } from "./ArchiveNavigation";

export default {
  id: "archive",
  title: "archive",
  icon: "archive",
  order: 20,
  children: [
    {
      kind: "group",
      id: "all-archives",
      title: "allArchives",
      children: [
        { kind: "rows", id: "archives", Rows: ArchiveRows },
      ],
    },
    {
      kind: "group",
      id: "library-archives",
      title: "libraryArchives",
      children: [
        { kind: "rows", id: "libraries", Rows: LibraryArchiveRows },
      ],
    },
  ],
} satisfies SidebarSection;
