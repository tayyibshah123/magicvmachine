const TooltipMgr = {
    el: null,
    init() { this.el = document.getElementById('tooltip'); },
    show(text, clientX, clientY, panel = null) {
        if(!this.el) return;
        this.el.innerHTML = text;
        this.el.classList.remove('hidden');
        // Measure against the full frame, independent of the previous tap.
        this.el.style.left = '0px';
        this.el.style.top = '0px';
        
        // Get Game Container bounds
        const container = document.getElementById('game-container');
        const cRect = container.getBoundingClientRect();
        
        // Calculate position relative to the container
        // clientX/Y are global mouse coordinates. 
        // We want the tooltip 'left'/'top' to be relative to the container's top-left.
        let left = clientX - cRect.left;
        let top = clientY - cRect.top;
        
        const tRect = this.el.getBoundingClientRect();
        
        // Offset to center above cursor
        top = top - tRect.height - 20;
        left = left - (tRect.width / 2);
        
        // Clamp to container bounds
        left = Math.max(8, Math.min(left, cRect.width - tRect.width - 10));
        if (top < 10) top = clientY - cRect.top + 40; // Flip to below if too close to top
        if (panel) {
            const belowPanel = panel.getBoundingClientRect().bottom - cRect.top + 8;
            if (belowPanel + tRect.height <= cRect.height - 10) top = belowPanel;
        }
        top = Math.max(8, Math.min(top, cRect.height - tRect.height - 10));
        
        const zoom = container.offsetWidth ? cRect.width / container.offsetWidth || 1 : 1;
        this.el.style.top = `${top / zoom}px`;
        this.el.style.left = `${left / zoom}px`;
    },
    hide() { if(this.el) this.el.classList.add('hidden'); }
};


export { TooltipMgr };
