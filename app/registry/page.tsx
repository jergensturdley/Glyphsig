import RegistryBrowser from "@/components/RegistryBrowser";

export const metadata = {
  title: "Registry · Glyphsig",
  description: "Look up names and extension ownership in the Glyphsig registry.",
};

export default function RegistryPage() {
  return <RegistryBrowser />;
}
