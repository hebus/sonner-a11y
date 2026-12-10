import { useRef, useState } from 'react';
import toast from 'sonner-a11y';

import { CodeBlock } from './CodeBlock';

export function Modal() {
    const [topLayer, setTopLayer] = useState(false);
    const dialog = useRef<HTMLDialogElement>(null);

    const change = (value: boolean) => {
        toast.config({ topLayer: value });
        setTopLayer(value);
    };

    return (
        <div>
            <h2>Modal dialog</h2>
            <p>
                A modal dialog opened with <code>showModal()</code> covers the page and makes everything outside of
                it inert, toasts included. With <code>topLayer</code>, the toasts move inside the open dialog: they
                stay visible, clickable and announced. Turn it off to see them disappear behind the dialog.
            </p>
            <div className="buttons">
                <button className="button" data-active={topLayer} onClick={() => change(true)}>
                    topLayer: true
                </button>
                <button className="button" data-active={!topLayer} onClick={() => change(false)}>
                    topLayer: false
                </button>
                <button className="button" onClick={() => dialog.current?.showModal()}>
                    Open modal dialog
                </button>
            </div>
            <dialog
                ref={dialog}
                aria-labelledby="demo-modal-title"
                style={{
                    border: '1px solid var(--gray4)',
                    borderRadius: 8,
                    background: 'var(--gray1)',
                    color: 'var(--gray12)',
                    padding: 24,
                    maxWidth: 420,
                }}
            >
                <h2 id="demo-modal-title">Modal dialog</h2>
                <p>
                    {topLayer
                        ? 'The toasts live inside this dialog: close one, or press Alt+T to reach it.'
                        : 'The toasts are behind this dialog, and inert.'}
                </p>
                <div className="buttons">
                    <button
                        className="button"
                        onClick={() => toast.success('Above the dialog', { closeButton: true, duration: 6000 })}
                    >
                        Show a toast
                    </button>
                    <button className="button" onClick={() => dialog.current?.close()}>
                        Close
                    </button>
                </div>
            </dialog>
            <CodeBlock>{`toast.config({ topLayer: ${topLayer} })`}</CodeBlock>
        </div>
    );
}
