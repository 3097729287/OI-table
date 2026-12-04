import type { SidebarSection } from "../../workspace/sidebarMenu";
import { TagRows } from "../../shared/library-navigation/TaxonomyNavigation";

export default {
  id: "catalog",
  title: "catalog",
  icon: "catalog",
  order: 10,
  children: [
    {
      kind: "group",
      id: "problems",
      title: "catalog",
      children: [
        { kind: "rows", id: "tags", Rows: TagRows },
      ],
    },
    {
      kind: "group",
      id: "problem-lists",
      title: "problemLists",
      children: [
        { kind: "view", viewId: "problem-lists", title: "allProblemLists" },
      ],
    },
  ],
} satisfies SidebarSection;
