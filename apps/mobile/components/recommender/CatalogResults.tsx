import { type ReactNode, useMemo } from "react";
import { useTranslation } from "react-i18next";
import { ActivityIndicator } from "react-native";
import { Uniwind } from "uniwind";
import FadeOutScaleDown from "@/components/FadeOutScaleDown";
import { Heading } from "@/components/ui/heading";
import { Text } from "@/components/ui/text";
import { VStack } from "@/components/ui/vstack";
import { useCatalogSearch } from "@/hooks/useCatalogSearch";
import type { CatalogItem, CatalogKind } from "@/services/recommender/types";

type Named = { artist?: string; title?: string };

type CatalogResultsProps = {
  query: string;
  kind: CatalogKind;
  // What the library has found, not to be listed a second time.
  inLibrary: Named[];
  notice?: string | null;
  renderItem: (item: CatalogItem) => ReactNode;
};

const nameOf = ({ artist = "", title = "" }: Named) =>
  `${artist}\n${title}`.toLowerCase();

// The part of a search that goes beyond the library. Nothing without a
// connected recommendation service.
export default function CatalogResults({
  query,
  kind,
  inLibrary,
  notice,
  renderItem,
}: CatalogResultsProps) {
  const { t } = useTranslation();
  const [white] = Uniwind.getCSSVariable(["--color-white"]) as string[];
  const { items, isEnabled, isSearching, isError, isUnsupported, refetch } =
    useCatalogSearch(query, kind);
  const found = useMemo(() => {
    const known = new Set(inLibrary.map(nameOf));
    return items.filter((item) => !known.has(nameOf(item)));
  }, [items, inLibrary]);

  if (!isEnabled) return null;
  return (
    <VStack className="mt-4">
      <Heading className="text-white px-6 mb-4" size="md">
        {t("app.catalog.title")}
      </Heading>
      {!!notice && (
        <Text className="text-primary-100 text-sm px-6 mb-4">{notice}</Text>
      )}
      {found.map(renderItem)}
      {isSearching ? (
        <ActivityIndicator size="small" color={white} />
      ) : isError ? (
        <FadeOutScaleDown
          testID="catalog-retry"
          className="px-6"
          disabled={isUnsupported}
          onPress={() => void refetch()}
        >
          <Text className="text-primary-100">
            {t(isUnsupported ? "app.catalog.outdated" : "app.catalog.error")}
          </Text>
        </FadeOutScaleDown>
      ) : (
        found.length === 0 && (
          <Text className="text-primary-100 px-6">
            {t(items.length ? "app.catalog.nothingElse" : "app.catalog.empty")}
          </Text>
        )
      )}
    </VStack>
  );
}
