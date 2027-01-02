import { BottomSheetTextInput } from "@gorhom/bottom-sheet";
import { useState } from "react";
import { TextInput } from "react-native";
import { Uniwind } from "uniwind";
import FadeOutScaleDown from "@/components/FadeOutScaleDown";
import { Box } from "@/components/ui/box";
import { Heading } from "@/components/ui/heading";
import { HStack } from "@/components/ui/hstack";
import { Text } from "@/components/ui/text";
import { VStack } from "@/components/ui/vstack";
import { cn } from "@/utils/tailwind";

type NumberRowProps = {
  label: string;
  description?: string;
  value: number;
  min?: number;
  max?: number;
  step?: number;
  isPercent?: boolean;
  disabled?: boolean;
  // A sheet only makes room for the keyboard around its own inputs.
  inSheet?: boolean;
  testID?: string;
  onChange: (value: number) => void;
};

const STEP_BUTTON =
  "items-center justify-center w-10 h-10 border border-emerald-500 bg-emerald-500 rounded-full";

export default function NumberRow({
  label,
  description,
  value,
  min = 0,
  max = 100,
  step = 1,
  isPercent = false,
  disabled = false,
  inSheet = false,
  testID,
  onChange,
}: NumberRowProps) {
  const [white] = Uniwind.getCSSVariable(["--color-white"]) as string[];
  const [draft, setDraft] = useState<string | null>(null);
  const Field = inSheet ? BottomSheetTextInput : TextInput;

  const commit = (next: number) => {
    setDraft(null);
    const allowed = Math.min(max, Math.max(min, next));
    if (allowed !== value) onChange(allowed);
  };
  const handleEndEditing = () => {
    if (draft != null) commit(draft === "" ? value : Number(draft));
  };

  return (
    <HStack
      className={cn(
        "items-center gap-x-4 py-3 justify-between",
        disabled && "opacity-50",
      )}
    >
      <VStack className="gap-y-2 flex-1">
        <Heading className="text-white font-normal" size="md">
          {label}
        </Heading>
        {!!description && (
          <Text className="text-primary-100 text-sm">{description}</Text>
        )}
      </VStack>
      <HStack className="items-center gap-x-2">
        <FadeOutScaleDown
          testID={testID && `${testID}-less`}
          onPress={() => commit(value - step)}
          disabled={disabled || value <= min}
          disabledOpacity={disabled ? 1 : undefined}
          className={STEP_BUTTON}
        >
          <Text className="text-primary-800 font-bold text-lg">-</Text>
        </FadeOutScaleDown>
        <Box className="flex-row items-center justify-center w-16 rounded-md bg-primary-600">
          <Field
            testID={testID}
            accessibilityLabel={label}
            value={draft ?? String(value)}
            onChangeText={(text) => setDraft(text.replace(/\D/g, ""))}
            onEndEditing={handleEndEditing}
            editable={!disabled}
            keyboardType="number-pad"
            maxLength={String(max).length}
            selectTextOnFocus
            style={{
              color: white,
              fontSize: 16,
              fontWeight: "bold",
              textAlign: "center",
              paddingVertical: 8,
              paddingHorizontal: 0,
              minWidth: 32,
            }}
          />
          {isPercent && <Text className="text-primary-100">%</Text>}
        </Box>
        <FadeOutScaleDown
          testID={testID && `${testID}-more`}
          onPress={() => commit(value + step)}
          disabled={disabled || value >= max}
          disabledOpacity={disabled ? 1 : undefined}
          className={STEP_BUTTON}
        >
          <Text className="text-primary-800 font-bold text-lg">+</Text>
        </FadeOutScaleDown>
      </HStack>
    </HStack>
  );
}
