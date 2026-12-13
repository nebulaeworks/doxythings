import { GraphLoader } from '../model/GraphLoader.js';
import { Recipe } from '../recipe/Recipe.js';
import { Store } from '../state/Store.js';
import { CommandBus } from '../state/CommandBus.js';
import { SelectCommand } from '../state/SelectCommand.js';
import { ElkLayoutEngine } from '../layout/ElkLayoutEngine.js';
import { CytoscapeLayoutEngine } from '../layout/CytoscapeLayoutEngine.js';
import { LayoutSwitcher } from '../layout/LayoutSwitcher.js';
import { CytoscapeRenderer } from '../render/CytoscapeRenderer.js';
import { WheelGestures } from '../render/WheelGestures.js';
import { Canvas } from '../ui/Canvas.js';
import { FocusBar } from '../ui/FocusBar.js';
import { FocusDefaults } from '../state/FocusDefaults.js';
import { ContextMenu } from '../ui/ContextMenu.js';
import { DocModal } from '../ui/DocModal.js';
import { InsideView } from '../ui/InsideView.js';
import { CodeView } from '../ui/CodeView.js';
import { SourceStore } from '../model/SourceStore.js';
import { FlowchartRenderer } from '../render/FlowchartRenderer.js';
import { InsideViewBuilder } from '../derive/InsideViewBuilder.js';
import { ClassAnalysis } from '../derive/ClassAnalysis.js';
import { LineTip } from '../ui/LineTip.js';
import { SavedViews } from '../ui/SavedViews.js';
import { ExclusionList } from '../ui/ExclusionList.js';
import { Legend } from '../ui/Legend.js';
import { FilterPanel } from '../ui/FilterPanel.js';
import { EntityPanel } from '../ui/EntityPanel.js';
import { RecipePanel } from '../ui/RecipePanel.js';
import { Toolbar } from '../ui/Toolbar.js';
import { TreeView } from '../ui/TreeView.js';
import { ViewService } from './ViewService.js';
import { UmlNotation } from '../notation/UmlNotation.js';
import { RecipeSimplifier } from '../derive/RecipeSimplifier.js';
import { AutoSection } from '../ui/AutoSection.js';
import { Splitter } from '../ui/Splitter.js';
import { UrlSync } from './UrlSync.js';
import { Toast } from '../ui/Toast.js';

/**
 * The composition root: the one place that knows every part of the
 * application and how they connect. Everything else receives what it needs
 * through its constructor.
 */
export class App {
  /** The browser window. @type {Window} */
  #window;

  /**
   * Create the application.
   *
   * @param {Window} window The browser window, which provides the graph data,
   * the page's elements and the drawing libraries.
   */
  constructor(window) {
    this.#window = window;
  }

  /**
   * Build the application and show it. A graph that cannot be read is
   * reported on the page instead.
   */
  start() {
    const doc = this.#window.document;
    let graph;
    try {
      graph = GraphLoader.fromGlobal(this.#window);
    } catch (error) {
      doc.getElementById('canvas').textContent = error.message;
      return;
    }
    const config = this.#window.DOXYTHINGS_CONFIG ?? {};
    // A link can hold steps that change nothing; the view is the same without them.
    const linked = UrlSync.read(this.#window);
    const store = new Store(graph, linked ? new RecipeSimplifier().simplify(linked, graph) : Recipe.empty());
    const bus = new CommandBus(store);
    const views = new ViewService(store);
    const get = (id) => doc.getElementById(id);

    const docs = new DocModal(get('docs'), store, bus, config.docBase ?? '');
    const measurer = doc.createElement('canvas').getContext('2d');
    const measure = (text, font) => {
      measurer.font = font;
      return measurer.measureText(text).width;
    };
    const insides = new InsideViewBuilder(graph);
    const notation = new UmlNotation(graph, measure, { marked: (e) => insides.hasLines(e) });
    const elk = new this.#window.ELK();
    const cytoscape = this.#window.cytoscape;
    const choices = [
      { id: 'elk-layered', label: 'ELK · layered', engine: new ElkLayoutEngine(elk, notation) },
      {
        id: 'elk-stress',
        label: 'ELK · stress',
        engine: new ElkLayoutEngine(elk, notation, 'stress'),
      },
      { id: 'elk-force', label: 'ELK · force', engine: new ElkLayoutEngine(elk, notation, 'force') },
      { id: 'elk-tree', label: 'ELK · tree', engine: new ElkLayoutEngine(elk, notation, 'mrtree') },
      {
        id: 'cy-fcose',
        label: 'Cytoscape · fcose',
        engine: new CytoscapeLayoutEngine(cytoscape, notation, 'fcose', { quality: 'default' }),
      },
    ];
    let storage = null;
    try {
      storage = this.#window.localStorage;
    } catch {
      // blocked storage: the choice is not remembered
    }
    const engine = new LayoutSwitcher(choices, storage);
    const reduceMotion = this.#window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const gestures = new WheelGestures(storage);
    const makeRenderer = (container, handlers, drawn = notation, fitZoom = Infinity) =>
      new CytoscapeRenderer(
        this.#window.cytoscape,
        container,
        doc.documentElement,
        handlers,
        drawn,
        reduceMotion ? 0 : 450,
        gestures,
        fitZoom,
      );
    const tip = new LineTip(doc, graph);
    const save = (blob, name) => this.#download(blob, name);
    const css = (name) => this.#window.getComputedStyle(doc.documentElement).getPropertyValue(name).trim();
    const code = new CodeView(get('code'), store, bus, {
      sources: SourceStore.forPage(doc, this.#window, config.sources === true),
      makeChart: (container, handlers) => new FlowchartRenderer(cytoscape, elk, container, measure, css, handlers, gestures),
      window: this.#window,
      storage,
      save,
    });
    const inside = new InsideView(get('inside'), store, bus, {
      builder: insides,
      analysis: new ClassAnalysis(graph),
      notation: (note, flag) => new UmlNotation(graph, measure, { rows: false, note, flag }),
      layouts: (drawn) => new LayoutSwitcher(this.#insideLayouts(elk, drawn), storage, 'doxythings.inside-layout'),
      makeRenderer: (container, drawn, handlers) => makeRenderer(container, handlers, drawn, 1.25),
      docs,
      code,
      window: this.#window,
      tip,
      save,
    });
    const openInside = (id) => {
      const entity = graph.entity(id);
      if (entity !== null) inside.open(entity);
    };
    const focus = new FocusDefaults();
    const menu = new ContextMenu(get('menu'), store, bus, docs, views, inside, code, focus);
    const toast = new Toast(doc);
    const say = (text) => toast.show(text);
    const canvas = new Canvas(get('canvas'), store, bus, views, engine, makeRenderer, menu, { say, openInside, tip, storage, focus });
    const saved = new SavedViews(get('saved-views'), store, bus, storage, this.#window.location.pathname, say);
    const toggleSidebar = () => get('main').classList.toggle('sidebar-hidden');
    const help = () => get('help').showModal();

    const components = [
      docs,
      inside,
      code,
      menu,
      canvas,
      new FocusBar(get('focus-bar'), store, bus, canvas, focus),
      saved,
      new Toolbar(get('toolbar'), store, bus, {
        canvas,
        layouts: engine,
        toggleSidebar,
        filters: get('filter-ribbon'),
        help,
        share: () => this.#share(say),
        exportImage: async () => save(await canvas.image(), 'code-view.png'),
        saved,
        gestures,
        storage,
      }),
      new TreeView(get('tree'), store, bus, views, menu),
      new EntityPanel(get('entity'), store, bus, views, docs, storage, inside, code),
      new ExclusionList(get('excluded'), store, bus, get('excluded-summary')),
      new RecipePanel(get('recipe'), store, bus, views, get('recipe-summary')),
      new FilterPanel(get('filters'), store, bus, canvas),
      new Legend(get('legend'), store, bus),
    ];
    for (const c of components) c.mount();
    const sidebar = get('sidebar');
    new Splitter(
      get('splitter'),
      {
        host: get('main'),
        variable: '--sidebar-width',
        axis: 'x',
        key: 'doxythings.sidebar',
        min: 220,
        max: () => this.#window.innerWidth * 0.7,
        start: () => get('main').getBoundingClientRect().left,
        size: () => sidebar.getBoundingClientRect().width,
      },
      storage,
    ).start();
    const tree = get('tree');
    new Splitter(
      get('tree-splitter'),
      {
        host: sidebar,
        variable: '--tree-max',
        axis: 'y',
        key: 'doxythings.tree',
        min: 60,
        max: () => sidebar.getBoundingClientRect().height - 120,
        start: () => tree.getBoundingClientRect().top,
        size: () => tree.getBoundingClientRect().height,
      },
      storage,
    ).start();
    new AutoSection(get('selected-section'), () => store.selection.ids.length === 0).start(store);

    if (graph.problems.length > 0) {
      const n = graph.problems.length;
      const first = graph.problems[0];
      toast.show(
        `This graph is incomplete: ${n} file${n === 1 ? '' : 's'} could not be read when it was built, ` +
          `so some of the code is missing (${first.file}: ${first.message}).`,
      );
    }
    if (UrlSync.present(this.#window) && UrlSync.read(this.#window) === null)
      toast.show('The link’s view could not be read, so the default view is shown.');
    new UrlSync(this.#window, store, bus, (text) => toast.show(text)).start();
    this.#window
      .matchMedia('(prefers-color-scheme: dark)')
      .addEventListener('change', () => canvas.restyle());
    doc.addEventListener('keydown', (e) => this.#shortcut(e, bus, help));
  }

  /**
   * The layouts the inside view offers. Layered runs left to right, as the
   * main view does, with the fields held in the last column, so the methods
   * read across to the data they work on.
   *
   * @param {object} elk An ELK instance.
   * @param {UmlNotation} notation The inside view's notation.
   * @return {Array<{id: string, label: string, engine: LayoutEngine}>} The choices.
   */
  #insideLayouts(elk, notation) {
    const fieldsLast = (node) =>
      node.kindClass === 'variable' ? { 'elk.layered.layering.layerConstraint': 'LAST' } : {};
    return [
      {
        id: 'elk-layered',
        label: 'ELK · layered',
        engine: new ElkLayoutEngine(elk, notation, 'layered', { nodeOptions: fieldsLast }),
      },
      { id: 'elk-stress', label: 'ELK · stress', engine: new ElkLayoutEngine(elk, notation, 'stress') },
      { id: 'elk-force', label: 'ELK · force', engine: new ElkLayoutEngine(elk, notation, 'force') },
      {
        id: 'cy-fcose',
        label: 'Cytoscape · fcose',
        engine: new CytoscapeLayoutEngine(this.#window.cytoscape, notation, 'fcose', { quality: 'default' }),
      },
    ];
  }

  /**
   * Hand a file to the browser to save, as a download.
   *
   * @param {Blob} blob The file's contents.
   * @param {string} name The file's name.
   */
  #download(blob, name) {
    const doc = this.#window.document;
    const url = this.#window.URL.createObjectURL(blob);
    const a = doc.createElement('a');
    a.href = url;
    a.download = name;
    doc.body.append(a);
    a.click();
    a.remove();
    this.#window.setTimeout(() => this.#window.URL.revokeObjectURL(url), 1000);
  }

  /**
   * Copy the view's link, which holds its recipe, and say so. Where the
   * clipboard cannot be written, the link is shown to copy by hand.
   *
   * @param {function(string): void} say Shows a short message.
   * @return {Promise<void>} Settles once the link is copied or shown.
   */
  async #share(say) {
    const link = this.#window.location.href;
    try {
      await this.#window.navigator.clipboard.writeText(link);
      say('Link to this view copied');
    } catch {
      this.#window.prompt('Copy this link:', link);
    }
  }

  /**
   * Handle the keyboard shortcuts: undo and redo (which move through the
   * browser's history too), help, and clearing the selection.
   *
   * @param {KeyboardEvent} event The key event.
   * @param {CommandBus} bus Carries out commands.
   * @param {function(): void} help Opens the help.
   */
  #shortcut(event, bus, help) {
    if (event.target.matches?.('input, textarea, select')) return;
    const mod = event.ctrlKey || event.metaKey;
    if (mod && event.key.toLowerCase() === 'z') {
      event.preventDefault();
      if (event.shiftKey) bus.redo();
      else bus.undo();
    } else if (mod && event.key.toLowerCase() === 'y') {
      event.preventDefault();
      bus.redo();
    } else if (event.key === '?' && !mod) {
      event.preventDefault();
      help();
    } else if (event.key === 'Escape') {
      bus.execute(new SelectCommand(null));
    }
  }
}
