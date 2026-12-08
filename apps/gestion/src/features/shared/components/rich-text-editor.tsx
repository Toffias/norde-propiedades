'use client';

import { Button } from '@norde/ui/components/button';
import {
  FormControl,
  FormDescription,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from '@norde/ui/components/form';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@norde/ui/components/select';
import { cn } from '@norde/ui/lib/utils';
import { FontSize, TextStyle } from '@tiptap/extension-text-style';
import { EditorContent, useEditor, useEditorState, type Editor } from '@tiptap/react';
import { StarterKit } from '@tiptap/starter-kit';
import {
  BoldIcon,
  ItalicIcon,
  ListIcon,
  ListOrderedIcon,
  Redo2Icon,
  UnderlineIcon,
  Undo2Icon,
  type LucideIcon,
} from 'lucide-react';
import type { Control, FieldPath, FieldValues } from 'react-hook-form';
import type { ReactNode } from 'react';

/** Tamaños de letra que ofrece el editor. Tienen que entrar en el rango que admite el core. */
const FONT_SIZES = [
  { value: '12px', label: 'Chica' },
  { value: 'normal', label: 'Normal' },
  { value: '18px', label: 'Grande' },
  { value: '22px', label: 'Muy grande' },
] as const;

const EXTENSIONS = [
  // Solo lo que admite una descripción: párrafos, negrita, cursiva, subrayado y listas.
  StarterKit.configure({
    blockquote: false,
    code: false,
    codeBlock: false,
    heading: false,
    horizontalRule: false,
    link: false,
    strike: false,
  }),
  TextStyle,
  FontSize,
];

function ToolbarButton({
  icon: Icon,
  label,
  active = false,
  disabled = false,
  onClick,
}: {
  readonly icon: LucideIcon;
  readonly label: string;
  readonly active?: boolean;
  readonly disabled?: boolean;
  readonly onClick: () => void;
}) {
  return (
    <Button
      type="button"
      variant="ghost"
      size="icon-sm"
      aria-label={label}
      title={label}
      aria-pressed={active}
      disabled={disabled}
      className={cn(active && 'bg-muted text-foreground')}
      // Sin esto, el botón le saca el foco al editor y se pierde la selección.
      onMouseDown={(event) => {
        event.preventDefault();
      }}
      onClick={onClick}
    >
      <Icon className="size-4" />
    </Button>
  );
}

function Toolbar({ editor }: { readonly editor: Editor }) {
  const state = useEditorState({
    editor,
    selector: ({ editor: e }) => ({
      bold: e.isActive('bold'),
      italic: e.isActive('italic'),
      underline: e.isActive('underline'),
      bulletList: e.isActive('bulletList'),
      orderedList: e.isActive('orderedList'),
      fontSize: readFontSize(e),
      canUndo: e.can().undo(),
      canRedo: e.can().redo(),
    }),
  });
  return (
    <div
      role="toolbar"
      aria-label="Formato"
      className="flex flex-wrap items-center gap-0.5 border-b border-input p-1"
    >
      <Select
        value={state.fontSize}
        onValueChange={(size) => {
          const chain = editor.chain().focus();
          if (size === 'normal') chain.unsetFontSize().run();
          else chain.setFontSize(size).run();
        }}
      >
        <SelectTrigger size="sm" className="h-8 w-28" aria-label="Tamaño de letra">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {FONT_SIZES.map((size) => (
            <SelectItem key={size.value} value={size.value}>
              {size.label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      <span className="mx-1 h-5 w-px bg-border" aria-hidden />
      <ToolbarButton
        icon={BoldIcon}
        label="Negrita"
        active={state.bold}
        onClick={() => editor.chain().focus().toggleBold().run()}
      />
      <ToolbarButton
        icon={ItalicIcon}
        label="Cursiva"
        active={state.italic}
        onClick={() => editor.chain().focus().toggleItalic().run()}
      />
      <ToolbarButton
        icon={UnderlineIcon}
        label="Subrayado"
        active={state.underline}
        onClick={() => editor.chain().focus().toggleUnderline().run()}
      />
      <span className="mx-1 h-5 w-px bg-border" aria-hidden />
      <ToolbarButton
        icon={ListIcon}
        label="Lista con viñetas"
        active={state.bulletList}
        onClick={() => editor.chain().focus().toggleBulletList().run()}
      />
      <ToolbarButton
        icon={ListOrderedIcon}
        label="Lista numerada"
        active={state.orderedList}
        onClick={() => editor.chain().focus().toggleOrderedList().run()}
      />
      <span className="mx-1 h-5 w-px bg-border" aria-hidden />
      <ToolbarButton
        icon={Undo2Icon}
        label="Deshacer"
        disabled={!state.canUndo}
        onClick={() => editor.chain().focus().undo().run()}
      />
      <ToolbarButton
        icon={Redo2Icon}
        label="Rehacer"
        disabled={!state.canRedo}
        onClick={() => editor.chain().focus().redo().run()}
      />
    </div>
  );
}

function readFontSize(editor: Editor): string {
  const size: unknown = editor.getAttributes('textStyle').fontSize;
  return FONT_SIZES.find((option) => option.value === size)?.value ?? 'normal';
}

/**
 * Tokko marca las líneas en blanco como `<div><br></div>`: en el editor eso es un párrafo con un
 * salto adentro y ocupa dos líneas. Como párrafo vacío ocupa una, igual que en la ficha.
 */
function withEmptyParagraphs(html: string): string {
  return html.replace(/<(p|div)>(?:\s|&nbsp;)*<br>(?:\s|&nbsp;)*<\/\1>/g, '<p></p>');
}

/** Editor de texto con formato. Devuelve HTML (vacío si no hay texto); el core lo sanea al guardar. */
export function RichTextEditor({
  value,
  onChange,
  onBlur,
  label,
  invalid = false,
}: {
  readonly value: string;
  readonly onChange: (html: string) => void;
  readonly onBlur: () => void;
  readonly label: string;
  readonly invalid?: boolean;
}) {
  const editor = useEditor({
    extensions: EXTENSIONS,
    content: withEmptyParagraphs(value),
    // Next renderiza en el servidor: el editor se monta recién en el navegador.
    immediatelyRender: false,
    editorProps: {
      attributes: {
        class: 'rich-text min-h-40 px-3 py-2 text-base outline-none md:text-sm',
        role: 'textbox',
        'aria-multiline': 'true',
        'aria-label': label,
      },
    },
    onUpdate: ({ editor: e }) => {
      onChange(e.isEmpty ? '' : e.getHTML());
    },
    onBlur: () => {
      onBlur();
    },
  });
  return (
    <div
      aria-invalid={invalid}
      className="w-full min-w-0 overflow-hidden rounded-lg border border-input bg-card transition-[color,box-shadow] focus-within:border-ring focus-within:ring-[3px] focus-within:ring-ring/50 aria-invalid:border-destructive aria-invalid:ring-destructive/20 dark:bg-input/30 dark:aria-invalid:ring-destructive/40"
    >
      {editor === null ? (
        <div className="min-h-50" aria-hidden />
      ) : (
        <>
          <Toolbar editor={editor} />
          <EditorContent editor={editor} />
        </>
      )}
    </div>
  );
}

/** Campo de formulario con el editor de texto con formato. */
export function RichTextField<T extends FieldValues>({
  control,
  name,
  label,
  ariaLabel,
  description,
}: {
  readonly control: Control<T>;
  readonly name: FieldPath<T>;
  readonly label: ReactNode;
  /** Nombre del editor para lectores de pantalla, si la etiqueta no es solo texto. */
  readonly ariaLabel?: string;
  readonly description?: string;
}) {
  return (
    <FormField
      control={control}
      name={name}
      render={({ field, fieldState }) => (
        <FormItem>
          <FormLabel>{label}</FormLabel>
          <FormControl>
            <RichTextEditor
              value={typeof field.value === 'string' ? field.value : ''}
              onChange={field.onChange}
              onBlur={field.onBlur}
              label={ariaLabel ?? (typeof label === 'string' ? label : '')}
              invalid={fieldState.invalid}
            />
          </FormControl>
          {description !== undefined && <FormDescription>{description}</FormDescription>}
          <FormMessage />
        </FormItem>
      )}
    />
  );
}
