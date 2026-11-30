'use client';
import { useState } from 'react';
import { useStore } from '@/components/app/Store';
import { SaveForm } from '@/components/app/SaveBar';
import { BulkImportPanel } from './BulkImportPanel.tsx';
import { QuizBankModal } from './QuizBankModal.tsx';

const LETTERS = ['A', 'B', 'C', 'D'] as const;

/** The quiz bank for curators: manage what is there, add one question, or import many. */
export function QuizAdmin() {
  const { quizBank, act } = useStore();
  const questions = quizBank ?? [];
  const [modalOpen, setModalOpen] = useState(false);
  const [questionText, setQuestionText] = useState('');
  const [options, setOptions] = useState<[string, string, string, string]>(['', '', '', '']);
  const [correctIndex, setCorrectIndex] = useState(0);
  const [why, setWhy] = useState('');
  const [added, setAdded] = useState(false);
  const reset = () => {
    setQuestionText('');
    setOptions(['', '', '', '']);
    setCorrectIndex(0);
    setWhy('');
  };

  return (
    <div className="flex flex-col gap-6 w-full">
      <section className="panel row between items-center gap-3 flex-wrap">
        <div>
          <p className="label">Question bank</p>
          <p className="h3 mt-1">
            {questions.length} question{questions.length === 1 ? '' : 's'}
          </p>
        </div>
        <button type="button" className="btn sm line" onClick={() => setModalOpen(true)}>
          Edit or delete questions
        </button>
      </section>

      <SaveForm
        className="panel stack [--g:16px]"
        label="New quiz question"
        saveLabel="Add question"
        extraDirty={correctIndex !== 0}
        onDiscard={reset}
        onSubmit={async () => {
          setAdded(false);
          const ok = await act('quizAdd', {
            question: questionText.trim(),
            options: options.map((o) => o.trim()),
            answer: correctIndex,
            why: why.trim(),
          });
          if (!ok) return false;
          reset();
          setAdded(true);
          return true;
        }}
      >
        <div className="row between items-center">
          <h2 className="h3">Add one question</h2>
          {added && (
            <span className="ok text-[14px]" role="status">
              Added to the bank.
            </span>
          )}
        </div>
        <label className="field">
          <span className="label">Question</span>
          <input
            className="input"
            required
            maxLength={200}
            placeholder="What is the time complexity of BFS?"
            value={questionText}
            onChange={(e) => setQuestionText(e.target.value)}
          />
        </label>
        <fieldset className="field m-0 p-0 border-0">
          <legend className="label mb-2">Options · tick the correct one</legend>
          <div className="[display:grid] grid-cols-2 gap-3 max-[640px]:grid-cols-1">
            {LETTERS.map((l, i) => (
              <div
                key={l}
                className={`flex items-center gap-2.5 py-1.5 pr-1.5 pl-3 [border:1px_solid_var(--line2)] ${
                  correctIndex === i
                    ? '[border-color:var(--tone-good)] [background:color-mix(in_srgb,var(--tone-good)_8%,transparent)]'
                    : ''
                }`}
              >
                <input
                  type="radio"
                  name="correct"
                  className="w-[18px] h-[18px] [accent-color:var(--tone-good)] cursor-pointer"
                  aria-label={`Option ${l} is correct`}
                  checked={correctIndex === i}
                  onChange={() => setCorrectIndex(i)}
                  data-save-ignore
                />
                <b className="font-label w-4">{l}</b>
                <input
                  className="input sm flex-1 min-w-0"
                  required
                  maxLength={200}
                  aria-label={`Option ${l}`}
                  placeholder={`Option ${l}`}
                  value={options[i]}
                  onChange={(e) => {
                    const next = [...options] as [string, string, string, string];
                    next[i] = e.target.value;
                    setOptions(next);
                  }}
                />
              </div>
            ))}
          </div>
        </fieldset>
        <label className="field">
          <span className="label">Explanation · optional, shown after answering</span>
          <textarea
            className="input"
            rows={2}
            maxLength={300}
            placeholder="Each step halves the search range."
            value={why}
            onChange={(e) => setWhy(e.target.value)}
          />
        </label>
      </SaveForm>

      <BulkImportPanel />

      <QuizBankModal isOpen={modalOpen} onClose={() => setModalOpen(false)} questions={questions} />
    </div>
  );
}
