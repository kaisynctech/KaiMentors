"use client";

import { useEffect, useRef, useState } from "react";
import { useEditor, EditorContent } from "@tiptap/react";
import StarterKit from "@tiptap/starter-kit";
import Underline from "@tiptap/extension-underline";
import styles from "./rich-text-editor.module.css";

interface RichTextEditorProps {
  defaultContent?: string;
  onChange: (html: string) => void;
  /** Adds Link and Quote buttons (articles). */
  allowLinks?: boolean;
}

export function RichTextEditor({ defaultContent = "", onChange, allowLinks = false }: RichTextEditorProps) {
  const [linkOpen, setLinkOpen] = useState(false);
  const [linkValue, setLinkValue] = useState("");
  const onChangeRef = useRef(onChange);
  useEffect(() => {
    onChangeRef.current = onChange;
  }, [onChange]);

  const editor = useEditor({
    extensions: [
      StarterKit.configure({
        underline: false,
        link: allowLinks
          ? { openOnClick: false, autolink: true, protocols: ["http", "https", "mailto"], defaultProtocol: "https" }
          : false,
      }),
      Underline,
    ],
    content: defaultContent,
    immediatelyRender: false,
    onUpdate: ({ editor }) => {
      onChangeRef.current(editor.getHTML());
    },
  });

  if (!editor) return null;

  function applyLink() {
    if (!editor) return;
    let href = linkValue.trim();
    if (!href) {
      editor.chain().focus().extendMarkRange("link").unsetLink().run();
      setLinkOpen(false);
      return;
    }
    if (!/^(https?:|mailto:)/i.test(href)) href = `https://${href}`;
    if (editor.state.selection.empty && !editor.isActive("link")) {
      editor.chain().focus().insertContent({ type: "text", text: href, marks: [{ type: "link", attrs: { href } }] }).run();
    } else {
      editor.chain().focus().extendMarkRange("link").setLink({ href }).run();
    }
    setLinkOpen(false);
  }

  return (
    <div className={styles.editor}>
      <div className={styles.toolbar} onMouseDown={(e) => e.preventDefault()}>
        <button
          type="button"
          className={`${styles.toolbarBtn} ${editor.isActive("bold") ? styles.active : ""}`}
          onClick={() => editor.chain().focus().toggleBold().run()}
          aria-label="Bold"
        >
          <strong>B</strong>
        </button>
        <button
          type="button"
          className={`${styles.toolbarBtn} ${editor.isActive("italic") ? styles.active : ""}`}
          onClick={() => editor.chain().focus().toggleItalic().run()}
          aria-label="Italic"
        >
          <em>I</em>
        </button>
        <button
          type="button"
          className={`${styles.toolbarBtn} ${editor.isActive("underline") ? styles.active : ""}`}
          onClick={() => editor.chain().focus().toggleUnderline().run()}
          aria-label="Underline"
        >
          <u>U</u>
        </button>
        <span className={styles.sep} />
        <button
          type="button"
          className={`${styles.toolbarBtn} ${editor.isActive("heading", { level: 2 }) ? styles.active : ""}`}
          onClick={() => editor.chain().focus().toggleHeading({ level: 2 }).run()}
          aria-label="Heading 2"
        >
          H2
        </button>
        <button
          type="button"
          className={`${styles.toolbarBtn} ${editor.isActive("heading", { level: 3 }) ? styles.active : ""}`}
          onClick={() => editor.chain().focus().toggleHeading({ level: 3 }).run()}
          aria-label="Heading 3"
        >
          H3
        </button>
        <span className={styles.sep} />
        <button
          type="button"
          className={`${styles.toolbarBtn} ${editor.isActive("bulletList") ? styles.active : ""}`}
          onClick={() => editor.chain().focus().toggleBulletList().run()}
          aria-label="Bullet list"
        >
          ≡
        </button>
        <button
          type="button"
          className={`${styles.toolbarBtn} ${editor.isActive("orderedList") ? styles.active : ""}`}
          onClick={() => editor.chain().focus().toggleOrderedList().run()}
          aria-label="Numbered list"
        >
          №
        </button>
        {allowLinks ? (
          <>
            <span className={styles.sep} />
            <button
              type="button"
              className={`${styles.toolbarBtn} ${editor.isActive("blockquote") ? styles.active : ""}`}
              onClick={() => editor.chain().focus().toggleBlockquote().run()}
              aria-label="Quote"
            >
              ❝
            </button>
            <button
              type="button"
              className={`${styles.toolbarBtn} ${editor.isActive("link") ? styles.active : ""}`}
              onClick={() => {
                setLinkValue((editor.getAttributes("link").href as string | undefined) ?? "");
                setLinkOpen((open) => !open);
              }}
              aria-label="Link"
            >
              🔗
            </button>
          </>
        ) : null}
      </div>
      {allowLinks && linkOpen ? (
        <div className={styles.linkBar}>
          <input
            aria-label="Link address"
            autoFocus
            onChange={(event) => setLinkValue(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter") {
                event.preventDefault();
                applyLink();
              }
              if (event.key === "Escape") setLinkOpen(false);
            }}
            placeholder="https://…"
            type="url"
            value={linkValue}
          />
          <button type="button" onClick={applyLink}>Add link</button>
          {editor.isActive("link") ? (
            <button
              type="button"
              onClick={() => {
                editor.chain().focus().extendMarkRange("link").unsetLink().run();
                setLinkOpen(false);
              }}
            >
              Remove
            </button>
          ) : null}
        </div>
      ) : null}
      <EditorContent editor={editor} className={styles.editorContent} />
    </div>
  );
}
