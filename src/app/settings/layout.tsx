import { SettingsTabs } from "@/components/settings/SettingsTabs";

export default function SettingsLayout({ children }: { children: React.ReactNode }) {
  return <div className="mx-auto max-w-3xl space-y-6 px-6 py-6">
    <h1 className="text-2xl font-bold">Settings</h1>
    <SettingsTabs />
    {children}
  </div>;
}
