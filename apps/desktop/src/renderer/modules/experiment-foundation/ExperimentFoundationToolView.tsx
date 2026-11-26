import { useState } from 'react';
import { ExperimentFoundationModule } from './ExperimentFoundationModule';
import {
  experimentFoundationAssetSubTabs,
  experimentFoundationTabs,
  type ExperimentFoundationAssetSubTabKey,
} from './constants';
import type { ExperimentFoundationPanelKey } from './types';

export interface ExperimentFoundationToolViewProps {
  platform: NodeJS.Platform;
  onBack: () => void;
}

/**
 * Retained Experiment Foundation administrative & asset authoring surface,
 * launched directly from Paper Workspace without any legacy shell chrome.
 */
export function ExperimentFoundationToolView({
  platform,
  onBack,
}: ExperimentFoundationToolViewProps) {
  const [activePanel, setActivePanel] = useState<ExperimentFoundationPanelKey>('overview');
  const [assetSubTab, setAssetSubTab] = useState<ExperimentFoundationAssetSubTabKey>('dataset');

  return (
    <div
      className={`pw-tool-shell${platform === 'darwin' ? ' mac' : ' win'}`}
      data-ui="page"
    >
      <header className="pw-tool-header">
        <div className="pw-tool-header-left">
          <button type="button" className="pw-btn" onClick={onBack}>
            ← 返回论文研究工作台
          </button>
          <span className="pw-tool-title">实验底座</span>
          <div className="pw-seg-tabs" role="tablist" aria-label="实验底座导航">
            {experimentFoundationTabs.map((tab) => (
              <button
                key={tab.key}
                type="button"
                role="tab"
                aria-selected={activePanel === tab.key}
                className={`pw-seg-tab${activePanel === tab.key ? ' active' : ''}`}
                onClick={() => setActivePanel(tab.key)}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </div>

        {activePanel === 'assets' && (
          <div className="pw-seg-tabs" role="tablist" aria-label="资产库子分类">
            {experimentFoundationAssetSubTabs.map((sub) => (
              <button
                key={sub.key}
                type="button"
                role="tab"
                aria-selected={assetSubTab === sub.key}
                className={`pw-seg-tab${assetSubTab === sub.key ? ' active' : ''}`}
                onClick={() => setAssetSubTab(sub.key)}
              >
                {sub.label}
              </button>
            ))}
          </div>
        )}
      </header>

      <main className="pw-tool-body pw-scroll">
        <ExperimentFoundationModule
          activePanel={activePanel}
          onSelectPanel={setActivePanel}
          assetSubTab={assetSubTab}
          onSelectAssetSubTab={setAssetSubTab}
        />
      </main>
    </div>
  );
}
