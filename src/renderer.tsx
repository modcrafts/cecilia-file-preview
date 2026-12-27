import {
  type ContentFileContext,
  defineRendererPlugin,
  type RendererExtensionContext,
} from '@acidify/cecilia-plugin-sdk/renderer';
import type { ReactNode } from 'react';

import { type FileSegment, InlineFilePreviewCard } from './PreviewCard.tsx';
import { classifyFileName, normalizeConfig } from './shared.ts';
import './styles.css';

function FilePreviewRenderer({
  ctx,
  segment,
  fileContext,
  inline,
  renderDefault,
}: {
  ctx: RendererExtensionContext;
  segment: FileSegment;
  fileContext: ContentFileContext;
  inline?: boolean;
  renderDefault: () => ReactNode;
}) {
  const rawConfig = ctx.config.useConfig<Record<string, unknown>>();
  const config = normalizeConfig(rawConfig);
  const classification = classifyFileName(segment.name, config.extraExtensions);

  if (!classification.previewable) {
    return <>{renderDefault()}</>;
  }

  return (
    <InlineFilePreviewCard
      ctx={ctx}
      segment={segment}
      fileContext={fileContext}
      classification={classification}
      config={config}
      inline={inline}
      renderDefault={renderDefault}
    />
  );
}

export default defineRendererPlugin({
  activate(ctx) {
    const canPreview = (name: string) => {
      const config = normalizeConfig(ctx.config.get<Record<string, unknown>>());
      return classifyFileName(name, config.extraExtensions).previewable;
    };

    ctx.messages.registerStandaloneRenderer({
      id: 'file-inline-preview-standalone',
      segmentType: 'file',
      priority: 50,
      match: (segment, { fileContext }) =>
        segment.type === 'file' && Boolean(fileContext && segment.fileId) && canPreview(segment.name),
      render: ({ segment, fileContext, renderDefault }) => {
        if (segment.type !== 'file' || !fileContext) return renderDefault();
        return (
          <FilePreviewRenderer
            ctx={ctx}
            segment={segment}
            fileContext={fileContext}
            renderDefault={renderDefault}
          />
        );
      },
    });

    ctx.messages.registerSegmentRenderer({
      id: 'file-inline-preview-segment',
      segmentType: 'file',
      priority: 50,
      match: (segment, { fileContext }) =>
        segment.type === 'file' && Boolean(fileContext && segment.fileId) && canPreview(segment.name),
      render: ({ segment, fileContext, renderDefault }) => {
        if (segment.type !== 'file' || !fileContext) return renderDefault();
        return (
          <FilePreviewRenderer
            ctx={ctx}
            segment={segment}
            fileContext={fileContext}
            inline
            renderDefault={renderDefault}
          />
        );
      },
    });
  },
});
