import RegistryBrowser from "@/components/RegistryBrowser";

export const metadata = {
  title: "Registry · Sealpost",
  description: "Look up names and extension ownership in the Sealpost registry.",
};

export default function RegistryPage() {
  return <RegistryBrowser />;
}
