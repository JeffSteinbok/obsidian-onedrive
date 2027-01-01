// A small Obsidian view double for rendering settings definitions.
export class ElementStub extends EventTarget {
	children: ElementStub[] = [];
	text = '';
	open = false;
	click?: () => Promise<void>;

	constructor(
		readonly tag = 'div',
		readonly options: {
			text?: string;
			href?: string;
			cls?: string;
			attr?: Record<string, string>;
		} = {}
	) {
		super();
		this.text = options.text ?? '';
	}

	empty() {
		this.children = [];
		this.text = '';
	}
	appendText(text: string) {
		this.text += text;
	}
	createEl(tag: string, options?: ElementStub['options']) {
		const child = new ElementStub(tag, options);
		this.children.push(child);
		return child;
	}
	createDiv(options?: ElementStub['options']) {
		return this.createEl('div', options);
	}
	createSvg = this.createEl;
	all(tag: string): ElementStub[] {
		return [
			...(this.tag === tag ? [this] : []),
			...this.children.flatMap((child) => child.all(tag)),
		];
	}
}

export function createFragment(render: (fragment: ElementStub) => void) {
	const fragment = new ElementStub('fragment');
	render(fragment);
	return fragment;
}

export class SettingStub {
	settingEl: ElementStub;
	nameEl: ElementStub;
	descEl: ElementStub;
	controlEl: ElementStub;

	constructor(parent: ElementStub) {
		this.settingEl = parent.createEl('setting');
		this.nameEl = this.settingEl.createEl('name');
		this.descEl = this.settingEl.createEl('desc');
		this.controlEl = this.settingEl.createEl('controls');
	}
	setClass(cls: string) {
		this.settingEl.options.cls = cls;
		return this;
	}
	setName(name: string) {
		this.nameEl.text = name;
		return this;
	}
	setDesc(desc: string | ElementStub) {
		this.descEl.empty();
		if (typeof desc === 'string') this.descEl.text = desc;
		else this.descEl.children.push(desc);
		return this;
	}
	addButton(render: (button: unknown) => void) {
		const element = this.controlEl.createEl('button');
		render({
			setButtonText(text: string) {
				element.text = text;
				return this;
			},
			setCta() {
				return this;
			},
			onClick(callback: ElementStub['click']) {
				element.click = callback;
				return this;
			},
		});
		return this;
	}
	// Unrelated inputs need no interaction in these rendering tests.
	addDropdown() {
		return this;
	}
	addText = this.addDropdown;
	addTextArea = this.addDropdown;
	addSlider = this.addDropdown;
	addExtraButton = this.addDropdown;
}
