import * as Menu from "@radix-ui/react-dropdown-menu";
import {
  Brain,
  Check,
  ChevronDown,
  Layers,
  Library,
  MessageCircle,
  Sparkles,
  Zap,
  type LucideIcon,
} from "lucide-react";
import "./chat-picker.css";

type Item = { value: string; label: string; hint?: string; icon: LucideIcon };
const sources: Item[] = [
  {
    value: "auto",
    label: "自动检索",
    hint: "根据问题决定是否查阅当前资料库",
    icon: Layers,
  },
  {
    value: "library",
    label: "仅资料库",
    hint: "只依据资料作答，附可核对的出处",
    icon: Library,
  },
  {
    value: "off",
    label: "不检索",
    hint: "使用模型和对话上下文直接回答",
    icon: MessageCircle,
  },
];
const reasoning: Item[] = [
  {
    value: "auto",
    label: "自动思考",
    hint: "沿用当前模型的默认设置",
    icon: Sparkles,
  },
  {
    value: "low",
    label: "轻量思考",
    hint: "适合简短问答和内容整理",
    icon: Zap,
  },
  {
    value: "high",
    label: "深入思考",
    hint: "适合复杂推理，可能耗时更长",
    icon: Brain,
  },
];
type Props = {
  value: string;
  onChange: (value: string) => void;
  efforts?: string[];
  model?: string;
};
export function ChatPicker({ value, onChange, efforts, model }: Props) {
  const label = efforts ? "思考强度" : "资料来源";
  const options = efforts
    ? reasoning.filter((o) => o.value === "auto" || efforts.includes(o.value))
    : sources;
  return (
    <Picker
      label={label}
      value={value}
      onChange={onChange}
      options={options}
      model={model}
      field={efforts ? "effort" : "sourceMode"}
    />
  );
}
export function Picker({
  label,
  value,
  onChange,
  options,
  model,
  field,
  disabled,
}: Omit<Props, "efforts"> & {
  label: string;
  options: Item[];
  field?: string;
  disabled?: boolean;
}) {
  const active = options.find((o) => o.value === value) ?? options[0];
  return (
    <>
      {field && <input type="hidden" name={field} value={active.value} />}
      <Menu.Root modal={false}>
        <Menu.Trigger
          disabled={disabled}
          type="button"
          aria-label={label}
          className="picker-trigger"
          title={label + " · " + active.label}
        >
          <active.icon size={16} />
          <span>{active.label}</span>
          <ChevronDown size={13} />
        </Menu.Trigger>
        <Menu.Portal>
          <Menu.Content
            aria-label={label}
            className="picker-menu"
            side="bottom"
            align="start"
            sideOffset={9}
            collisionPadding={12}
          >
            <Menu.Label>
              {label}
              {model && (
                <span className="picker-model" title={model}>
                  {model}
                </span>
              )}
            </Menu.Label>
            <Menu.RadioGroup value={active.value} onValueChange={onChange}>
              {options.map((o) => (
                <Menu.RadioItem
                  className="picker-item"
                  value={o.value}
                  key={o.value}
                  aria-label={o.label}
                  textValue={o.label}
                >
                  <o.icon size={17} />
                  <span>
                    {o.label}
                    {o.hint && <small>{o.hint}</small>}
                  </span>
                  <Menu.ItemIndicator>
                    <Check size={16} strokeWidth={2.4} />
                  </Menu.ItemIndicator>
                </Menu.RadioItem>
              ))}
            </Menu.RadioGroup>
          </Menu.Content>
        </Menu.Portal>
      </Menu.Root>
    </>
  );
}
