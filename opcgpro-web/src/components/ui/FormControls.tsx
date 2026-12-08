"use client";

import {
  Children,
  isValidElement,
  useId,
  useState,
  type ChangeEvent,
  type ComponentProps,
  type ReactElement,
  type ReactNode,
} from "react";
import { Search } from "lucide-react";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectLabel,
  SelectTrigger,
} from "@/components/ui/select";
import { cn } from "@/lib/utils";

/**
 * Editorial TCG 表单原语：底线式输入 + Radix 下拉/复选。
 *
 * 形态直接取 Stitch 参考稿（项目 5218067742491369923）的 input / select：
 * 无框体、无圆角、无底色，只留 1px 底线；聚焦时底线转主色，不加光环。
 *
 * SelectField 解析 option / optgroup，把空字符串映射成 Radix 可接受的内部值，
 * 再把真实值通过 onChange 和隐藏域交还给调用方与 FormData。
 */

/** 输入框基础态：透明底 + 底线，聚焦只换底线颜色。高度保留 44px 触控区。 */
const FIELD_BASE =
  "w-full min-h-11 rounded-none border-0 border-b border-outline bg-transparent px-0 py-2 " +
  "text-body-md text-on-surface " +
  "transition-[border-color,color] duration-state-change " +
  "placeholder:text-on-surface-muted " +
  "hover:border-outline-strong " +
  "focus:border-primary focus:outline-none focus:ring-0 " +
  "disabled:cursor-not-allowed disabled:opacity-60 " +
  "aria-[invalid=true]:border-error";

/** 供 SiteChrome 复用的兼容常量：旧调用点仍按 FIELD_UNDERLINE 引用，值即上述底线式。 */
export const FIELD_OUTLINE = FIELD_BASE;

/** Radix Select.Item 拒绝空字符串，空选项在组件内部用这个占位值。 */
const RADIX_EMPTY = "__RADIX_EMPTY__";

/**
 * 文本输入。type 默认 text，其余属性原样透传。
 * 传 invalid 时会写 aria-invalid 并套用错误态配色。
 */
export function TextField({
  invalid,
  className = "",
  ...props
}: ComponentProps<"input"> & { invalid?: boolean }) {
  return (
    <input
      {...props}
      aria-invalid={invalid || undefined}
      className={`${FIELD_BASE} ${className}`}
    />
  );
}

/**
 * 带放大镜的搜索框。
 *
 * 底线式输入没有左右内距（px-0），放大镜只能靠 pl-* 让位；此前调用点各写一份
 * `absolute bottom-[13px] left-0` 的经验值，输入框一旦被别处样式改成框体/胶囊，
 * 图标就浮到输入框外面，看起来像「放大镜和输入框串位」。
 * 这里把图标定位（垂直居中）和内距（pl-7）绑在同一个组件里，
 * 外层高度、形态变化都不再影响两者的相对位置。
 */
export function SearchField({
  className = "",
  wrapperClassName = "",
  ...props
}: Omit<ComponentProps<"input">, "type"> & { wrapperClassName?: string }) {
  return (
    <span className={cn("relative flex w-full min-w-0 items-center", wrapperClassName)}>
      <Search
        size={16}
        aria-hidden="true"
        className="pointer-events-none absolute left-0 top-1/2 -translate-y-1/2 text-on-surface-muted"
      />
      <input {...props} type="search" className={cn(FIELD_BASE, "pl-7", className)} />
    </span>
  );
}

/** 多行文本域：与输入框同框体，纵向可拉伸。 */
export function TextArea({
  invalid,
  className = "",
  ...props
}: ComponentProps<"textarea"> & { invalid?: boolean }) {
  return (
    <textarea
      {...props}
      aria-invalid={invalid || undefined}
      className={`${FIELD_BASE} resize-y ${className}`}
    />
  );
}

type SelectOption = {
  value: string;
  label: ReactNode;
  disabled: boolean;
  selected: boolean;
  className?: string;
};

type SelectNode =
  | ({ kind: "option" } & SelectOption)
  | { kind: "group"; label: ReactNode; options: SelectOption[] };

function stringifySelectValue(value: string | number | readonly string[] | undefined | null): string {
  if (value == null) return "";
  return Array.isArray(value) ? value.map(String).join(",") : String(value);
}

function toRadixValue(value: string): string {
  return value === "" ? RADIX_EMPTY : value;
}

function fromRadixValue(value: string): string {
  return value === RADIX_EMPTY ? "" : value;
}

function optionLabelText(label: ReactNode): string {
  if (label == null || typeof label === "boolean") return "";
  if (typeof label === "string" || typeof label === "number") return String(label);
  if (Array.isArray(label)) return label.map(optionLabelText).join("");
  if (isValidElement(label)) {
    const props = label.props as { children?: ReactNode };
    return optionLabelText(props.children);
  }
  return "";
}

function readOption(element: ReactElement): SelectOption {
  const props = element.props as {
    value?: string | number | readonly string[];
    disabled?: boolean;
    selected?: boolean;
    children?: ReactNode;
    className?: string;
  };
  const text = optionLabelText(props.children).trim();
  const value = props.value == null
    ? text
    : Array.isArray(props.value) ? props.value.map(String).join(",") : String(props.value);
  return {
    value,
    label: props.children ?? text,
    disabled: Boolean(props.disabled),
    selected: Boolean(props.selected),
    className: props.className,
  };
}

function parseSelectChildren(children: ReactNode): SelectNode[] {
  const nodes: SelectNode[] = [];
  const visit = (node: ReactNode) => {
    Children.forEach(node, (child) => {
      if (!isValidElement(child)) return;
      if (child.type === "option") {
        nodes.push({ kind: "option", ...readOption(child) });
        return;
      }
      if (child.type === "optgroup") {
        const props = child.props as { label?: ReactNode; disabled?: boolean; children?: ReactNode };
        const options: SelectOption[] = [];
        const walk = (inner: ReactNode) => {
          Children.forEach(inner, (optionChild) => {
            if (!isValidElement(optionChild) || optionChild.type !== "option") return;
            const option = readOption(optionChild);
            options.push(props.disabled ? { ...option, disabled: true } : option);
          });
        };
        walk(props.children);
        nodes.push({ kind: "group", label: props.label ?? "", options });
      }
    });
  };
  visit(children);
  return nodes;
}

function firstOptionValue(nodes: SelectNode[]): string | undefined {
  for (const node of nodes) {
    if (node.kind === "option") return node.value;
    if (node.options.length > 0) return node.options[0].value;
  }
  return undefined;
}

/** 按值取选项文案，供触发器自绘当前选中项。 */
function optionLabelForValue(nodes: SelectNode[], value: string): ReactNode {
  for (const node of nodes) {
    const options = node.kind === "option" ? [node] : node.options;
    const hit = options.find((option) => option.value === value);
    if (hit) return hit.label;
  }
  return undefined;
}

function selectedOptionValue(nodes: SelectNode[]): string | undefined {
  for (const node of nodes) {
    const options = node.kind === "option" ? [node] : node.options;
    const selected = options.find((option) => option.selected);
    if (selected) return selected.value;
  }
  return undefined;
}

function renderSelectNodes(nodes: SelectNode[]): ReactNode {
  return nodes.map((node, index) => {
    if (node.kind === "option") {
      return (
        <SelectItem
          key={`${node.value}\u0000${index}`}
          value={toRadixValue(node.value)}
          disabled={node.disabled || undefined}
          className={node.className}
        >
          {node.label}
        </SelectItem>
      );
    }
    return (
      <SelectGroup key={`group-${index}`}>
        {node.label ? <SelectLabel>{node.label}</SelectLabel> : null}
        {node.options.map((option, optionIndex) => (
          <SelectItem
            key={`${option.value}\u0000${optionIndex}`}
            value={toRadixValue(option.value)}
            disabled={option.disabled || undefined}
            className={option.className}
          >
            {option.label}
          </SelectItem>
        ))}
      </SelectGroup>
    );
  });
}

function emitSelectChange(
  onChange: ComponentProps<"select">["onChange"],
  value: string,
  name: string,
) {
  onChange?.({
    target: { value, name },
    currentTarget: { value, name },
  } as ChangeEvent<HTMLSelectElement>);
}

/**
 * 下拉选择。子节点仍写 option / optgroup；弹出层走 Portal，避免被卡片或弹窗裁切。
 * 受控传 value，非受控传 defaultValue。带 name 时用隐藏域提交真实值，空字符串不会变成 Radix 占位值。
 */
export function SelectField({
  invalid,
  className = "",
  children,
  wrapperClassName = "",
  value,
  defaultValue,
  onChange,
  name,
  id,
  disabled,
  required,
  form,
  multiple: _multiple,
  size: _size,
  ...props
}: ComponentProps<"select"> & { invalid?: boolean; wrapperClassName?: string }) {
  const autoId = useId();
  const fieldId = id ?? autoId;
  const nodes = parseSelectChildren(children);
  const isControlled = value !== undefined;
  const [uncontrolledValue, setUncontrolledValue] = useState(() => {
    if (defaultValue !== undefined) return stringifySelectValue(defaultValue);
    return selectedOptionValue(nodes) ?? firstOptionValue(nodes) ?? "";
  });
  const currentValue = isControlled ? stringifySelectValue(value) : uncontrolledValue;
  const fieldName = name ?? "";

  return (
    <span className={cn("relative inline-flex w-full min-w-0 items-center", wrapperClassName)} data-select-wrapper>
      <Select
        value={toRadixValue(currentValue)}
        onValueChange={(next) => {
          const real = fromRadixValue(next);
          if (!isControlled) setUncontrolledValue(real);
          emitSelectChange(onChange, real, fieldName);
        }}
        disabled={disabled}
        required={required}
        form={form}
      >
        <SelectTrigger
          id={fieldId}
          aria-label={props["aria-label"]}
          aria-labelledby={props["aria-labelledby"]}
          aria-describedby={props["aria-describedby"]}
          aria-invalid={invalid || props["aria-invalid"] || undefined}
          title={props.title}
          tabIndex={props.tabIndex}
          autoFocus={props.autoFocus}
          className={className}
        >
          {/*
           * 触发器自己渲染选中项文案：Radix 的 SelectValue 依赖 SelectContent 挂载后才能
           * 把 ItemText 传送进来，而弹出层只在打开时渲染，于是未展开前按钮是空白的。
           */}
          <span className="min-w-0 truncate">
            {optionLabelForValue(nodes, currentValue) ?? currentValue}
          </span>
        </SelectTrigger>
        <SelectContent>{renderSelectNodes(nodes)}</SelectContent>
      </Select>
      {name ? <input type="hidden" name={name} value={currentValue} disabled={disabled} form={form} /> : null}
    </span>
  );
}

/** 带标签的字段包壳：标签上、控件下，垂直 1.5 间距。 */
export function Field({
  label,
  hint,
  error,
  htmlFor,
  children,
  className = "",
}: {
  label: ReactNode;
  hint?: ReactNode;
  error?: ReactNode;
  htmlFor?: string;
  children: ReactNode;
  className?: string;
}) {
  return (
    <label htmlFor={htmlFor} className={`flex min-w-0 flex-col gap-1.5 ${className}`}>
      <span className="text-label-sm text-on-surface">{label}</span>
      {children}
      {error ? (
        <span role="alert" className="text-label-sm text-error">{error}</span>
      ) : hint ? (
        <span className="text-label-sm text-on-surface-muted">{hint}</span>
      ) : null}
    </label>
  );
}

function emitCheckboxChange(
  onChange: ComponentProps<"input">["onChange"],
  checked: boolean,
  name: string,
  value: string,
) {
  onChange?.({
    target: { checked, name, value, type: "checkbox" },
    currentTarget: { checked, name, value, type: "checkbox" },
  } as ChangeEvent<HTMLInputElement>);
}

/** 复选框行：Radix Checkbox + 标签，整行可点。 */
export function CheckboxField({
  label,
  className = "",
  checked,
  defaultChecked,
  onChange,
  disabled,
  id,
  name,
  value,
  required,
  type: _type,
  ...props
}: ComponentProps<"input"> & { label: ReactNode }) {
  const autoId = useId();
  const fieldId = id ?? autoId;
  const isControlled = checked !== undefined;
  const submittedValue = value == null || value === "" ? "on" : String(value);

  return (
    <label htmlFor={fieldId} className={`inline-flex cursor-pointer items-center gap-2 text-body-sm text-on-surface ${className}`}>
      <Checkbox
        id={fieldId}
        name={name}
        value={submittedValue}
        required={required}
        disabled={disabled}
        checked={isControlled ? Boolean(checked) : undefined}
        defaultChecked={isControlled ? undefined : Boolean(defaultChecked)}
        aria-label={props["aria-label"]}
        aria-describedby={props["aria-describedby"]}
        aria-invalid={props["aria-invalid"]}
        onCheckedChange={(next) => {
          emitCheckboxChange(onChange, next === true, name ?? "", submittedValue);
        }}
      />
      <span className="min-w-0">{label}</span>
    </label>
  );
}

export const FormInput = TextField;
export const FormTextarea = TextArea;
export const FormSelect = SelectField;
