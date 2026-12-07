import { MCP_RELEASE_INFO } from "./mcp-config";

const releaseDay = "2026-12-07";

export type UpdateDestination = "calorie-burn" | "calendar" | "training" | "connector-guide" | "insight-check-ins" | "reminders";

export interface AppUpdate {
  id: string;
  title: string;
  day: string;
  details: string[];
  action: UpdateDestination;
}

export type InboxUpdate = AppUpdate & { read: boolean };

export const APP_UPDATES_PUSH = {
  updateId: "dec-2026-chatgpt-check-ins",
  audienceBefore: new Date("2026-12-07T11:15:00Z"),
  expiresAt: new Date("2026-12-14T11:15:00Z"),
  title: "ChatGPT insights are here",
  body: "Get new insights now or pick your times. Open Updates for the setup.",
  url: "/?updates=1",
};

const insightUpdate: AppUpdate = {
  id: APP_UPDATES_PUSH.updateId,
  title: "Try ChatGPT insights",
  day: releaseDay,
  action: "insight-check-ins",
  details: [
    "Want to know what’s worth paying attention to? ChatGPT can look across your food, workouts, sleep and body data, then save short insights in the right spots.",
    "Go to AI Assistants in Settings and turn on Insights. If you haven’t linked ChatGPT yet, follow the ChatGPT setup steps there first.",
    "Choose Just this once, or pick when you want regular insights. Copy the prompt and paste it into the ChatGPT chat where you talk about your goals. If you already scheduled insights, use that task’s chat to update it.",
    "It asks ChatGPT for insights straight away. Open the bell and tap Insights to see them together. Use the Read filter inside Insights to revisit insights you’ve read. Insights expire after a week.",
    "Repeats and exact times depend on your ChatGPT plan. Check the schedule ChatGPT confirms in the chat.",
  ],
};

const widgetUpdate: AppUpdate = {
  id: "dec-2026-widgets",
  title: "Make Body and Training yours",
  day: releaseDay,
  action: "training",
  details: [
    "Tap Edit widgets at the bottom of Body or Training to keep the cards you use and move them into your preferred order.",
    "Strain and Recovery are easier to scan. Open Strain breakdown to see how your daily guide is calculated.",
    "Swipe left to go back from a detail screen, or tap the active tab to return to its main screen.",
  ],
};

const recentUpdates: AppUpdate[] = [
  {
    id: "dec-2026-setup",
    title: "Set your own calorie burn",
    action: "calorie-burn",
    day: releaseDay,
    details: [
      "Your watch can be a bit generous with calories burned. Set your own daily estimate and keep syncing sleep, steps and workouts.",
      "Choose Maintenance to stay near your calorie target. Within 50 kcal counts as on track.",
      "Daytime tracking now shows Strain and Steps side by side. You can log weight later from Body.",
    ],
  },
  {
    id: "dec-2026-sync",
    title: "Faster calendar and clearer sync",
    action: "calendar",
    day: releaseDay,
    details: [
      "The calendar opens straight away and loads your workouts as they come in.",
      "Regular wearable sync covers the latest three local dates. For older gaps, import history from Settings.",
      "If an Apple Health workout is missing, open the Open Wearables app on your phone and sync it there first.",
    ],
  },
  {
    id: "dec-2026-training-food",
    title: "Share workouts and meal photos",
    action: "training",
    day: releaseDay,
    details: [
      "Training shows recent activities and workout details you can share. In Nutrition, select the meal photos you want to share from your gallery.",
      "Food search finds favourites and previously logged products. You can also manage favourites through the FitnessTrackr connector.",
    ],
  },
];

export function appUpdates(mcpEnabled: boolean): AppUpdate[] {
  if (!mcpEnabled) return [widgetUpdate, ...recentUpdates];
  return [
    insightUpdate,
    widgetUpdate,
    {
      id: `mcp-reinstall-${MCP_RELEASE_INFO.version}`,
      title: "Link FitnessTrackr again in ChatGPT",
      action: "connector-guide",
      day: releaseDay,
      details: [
        "If you linked FitnessTrackr in ChatGPT before this update, remove the old connector and link it again using the setup guide.",
      ],
    },
    ...recentUpdates,
  ];
}
