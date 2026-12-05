import './shared.styles.css';
export const toastStack =
  'fixed right-5 bottom-5 z-90 flex flex-col gap-2 items-end pointer-events-none print:hidden! max-[861px]:bottom-18';

export const previewCard =
  '[border:1px_solid_var(--line2)] [background:var(--bg)] [box-shadow:4px_4px_0_var(--line2)] flex flex-col items-center';

export const previewMeta =
  '[&_.dim]:font-label [&_.dim]:text-[14px] [&_.dim]:mr-2 self-stretch p-[10px_14px] [background:var(--panel)] [border-bottom:1px_solid_var(--line2)] text-[15px] wrap-anywhere';

export const modalHead =
  'cm-modal-head evm-modal-head max-[641px]:p-[10px_14px]! flex items-center justify-between gap-3 p-[12px_20px] [border-bottom:2px_solid_var(--ink)] [background:var(--bg)] box-border [.ev-detail_&]:flex [.ev-detail_&]:items-center [.ev-detail_&]:justify-between [.ev-detail_&]:gap-3 [.ev-detail_&]:p-[12px_20px] [.ev-detail_&]:[border-bottom:2px_solid_var(--ink)] [.ev-detail_&]:[background:var(--bg)] [.ev-detail_&]:box-border';

export const formFoot =
  'flex items-center justify-between gap-3 flex-wrap pt-[4px] [border-top:1px_solid_var(--line)]';
